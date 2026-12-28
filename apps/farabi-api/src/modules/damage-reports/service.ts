import {
  type CreateDamageReportParsed,
  type DamageReportDto,
  type DamageReportMutationResponse,
  type DamageReportSummary,
  type DamageReportsPdfQuery,
  type ListDamageReportsQuery,
  type PaginatedDamageReportsResponse,
  type ReservationDto,
  type UpdateDamageReportParsed,
  type UserRole,
} from "@farabi/shared";
import {
  and,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  catalogRecords,
  copies,
  damageReports,
  libraryUnits,
  loans,
  schoolMaterials,
  shelfLocations,
  users,
  type FarabiDatabase,
} from "../../db/index";
import { transactionWithDeadlockRetry } from "../../db/transaction";
import { AppError } from "../../errors";
import {
  fetchReservationDtoById,
  lockSchoolMaterialsInTx,
  offerAvailableCopiesToQueueInTx,
} from "../circulation/service";
import {
  escapeIlikePattern,
  isPgUniqueViolation,
  searchMatches,
  writeAuditLog,
  type DbOrTx,
} from "../inventory-helpers";

export interface DamageReportActor {
  readonly userId: string;
  readonly schoolId: string;
  readonly role: UserRole;
}

type DamageReportFilterInput = Pick<
  DamageReportsPdfQuery,
  "status" | "severity" | "damageType" | "q" | "fromDate" | "toDate"
> & {
  copyId?: string | undefined;
};

const reportedByUsers = alias(users, "reported_by_users");
const resolvedByUsers = alias(users, "resolved_by_users");

function buildBaseConditions(
  db: DbOrTx,
  schoolId: string,
  filters: Omit<DamageReportFilterInput, "status">,
): SQL[] {
  const conditions: SQL[] = [eq(damageReports.schoolId, schoolId)];

  if (filters.severity) {
    conditions.push(eq(damageReports.severity, filters.severity));
  }
  if (filters.damageType) {
    conditions.push(eq(damageReports.damageType, filters.damageType));
  }
  if (filters.copyId) {
    conditions.push(eq(damageReports.copyId, filters.copyId));
  }
  if (filters.fromDate) {
    conditions.push(
      sql`(${damageReports.createdAt} AT TIME ZONE 'Europe/Istanbul')::date >= ${filters.fromDate}::date`,
    );
  }
  if (filters.toDate) {
    conditions.push(
      sql`(${damageReports.createdAt} AT TIME ZONE 'Europe/Istanbul')::date <= ${filters.toDate}::date`,
    );
  }
  if (filters.q) {
    const escaped = escapeIlikePattern(filters.q);
    const containsPattern = `%${escaped}%`;
    const compactIsbn = escapeIlikePattern(filters.q.replace(/[\s-]+/g, ""));

    // Separate subqueries let PostgreSQL use catalog_records_search_idx cleanly.
    const matchingMaterialIds = db
      .select({ id: schoolMaterials.id })
      .from(schoolMaterials)
      .innerJoin(
        catalogRecords,
        eq(catalogRecords.id, schoolMaterials.catalogRecordId),
      )
      .where(
        and(
          eq(schoolMaterials.schoolId, schoolId),
          or(
            searchMatches(catalogRecords.title, containsPattern),
            searchMatches(catalogRecords.author, containsPattern),
            ilike(catalogRecords.isbn, `%${compactIsbn}%`),
          ),
        ),
      );

    const matchingCopyIds = db
      .select({ id: copies.id })
      .from(copies)
      .where(
        and(
          eq(copies.schoolId, schoolId),
          or(
            searchMatches(copies.assetNumber, containsPattern),
            inArray(copies.schoolMaterialId, matchingMaterialIds),
          ),
        ),
      );

    const searchClause = or(
      searchMatches(damageReports.description, containsPattern),
      searchMatches(damageReports.resolutionNotes, containsPattern),
      inArray(damageReports.copyId, matchingCopyIds),
    );
    if (searchClause) {
      conditions.push(searchClause);
    }
  }

  return conditions;
}

const DAMAGE_REPORT_SELECT_FIELDS = {
  id: damageReports.id,
  copyId: damageReports.copyId,
  schoolMaterialId: copies.schoolMaterialId,
  assetNumber: copies.assetNumber,
  materialTitle: catalogRecords.title,
  materialAuthor: catalogRecords.author,
  materialIsbn: catalogRecords.isbn,
  unitName: libraryUnits.name,
  shelfCode: shelfLocations.code,
  copyLoanStatus: copies.loanStatus,
  copyCondition: copies.condition,
  copyDeletedAt: copies.deletedAt,
  severity: damageReports.severity,
  damageType: damageReports.damageType,
  status: damageReports.status,
  description: damageReports.description,
  resolutionNotes: damageReports.resolutionNotes,
  reportedByName: reportedByUsers.fullName,
  resolvedByName: resolvedByUsers.fullName,
  createdAt: damageReports.createdAt,
  updatedAt: damageReports.updatedAt,
  resolvedAt: damageReports.resolvedAt,
} as const;

type DamageReportRow = {
  id: string;
  copyId: string;
  schoolMaterialId: string;
  assetNumber: string;
  materialTitle: string;
  materialAuthor: string | null;
  materialIsbn: string | null;
  unitName: string;
  shelfCode: string | null;
  copyLoanStatus: DamageReportDto["copyLoanStatus"];
  copyCondition: DamageReportDto["copyCondition"];
  copyDeletedAt: Date | null;
  severity: DamageReportDto["severity"];
  damageType: DamageReportDto["damageType"];
  status: DamageReportDto["status"];
  description: string;
  resolutionNotes: string | null;
  reportedByName: string;
  resolvedByName: string | null;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
};

function mapDamageReportDto(row: DamageReportRow): DamageReportDto {
  return {
    id: row.id,
    copyId: row.copyId,
    schoolMaterialId: row.schoolMaterialId,
    assetNumber: row.assetNumber,
    materialTitle: row.materialTitle,
    materialAuthor: row.materialAuthor ?? null,
    materialIsbn: row.materialIsbn ?? null,
    unitName: row.unitName,
    shelfCode: row.shelfCode ?? null,
    copyLoanStatus: row.copyLoanStatus,
    copyCondition: row.copyCondition,
    copyDeletedAt: row.copyDeletedAt ? row.copyDeletedAt.toISOString() : null,
    severity: row.severity,
    damageType: row.damageType,
    status: row.status,
    description: row.description,
    resolutionNotes: row.resolutionNotes ?? null,
    reportedByName: row.reportedByName,
    resolvedByName: row.resolvedByName ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
  };
}

async function fetchDamageReportDtoById(
  executor: DbOrTx,
  schoolId: string,
  reportId: string,
): Promise<DamageReportDto | null> {
  const [row] = await executor
    .select(DAMAGE_REPORT_SELECT_FIELDS)
    .from(damageReports)
    .innerJoin(
      copies,
      and(
        eq(copies.schoolId, damageReports.schoolId),
        eq(copies.id, damageReports.copyId),
      ),
    )
    .innerJoin(
      schoolMaterials,
      and(
        eq(schoolMaterials.schoolId, copies.schoolId),
        eq(schoolMaterials.id, copies.schoolMaterialId),
      ),
    )
    .innerJoin(
      catalogRecords,
      eq(catalogRecords.id, schoolMaterials.catalogRecordId),
    )
    .innerJoin(
      libraryUnits,
      and(
        eq(libraryUnits.schoolId, copies.schoolId),
        eq(libraryUnits.id, copies.unitId),
      ),
    )
    .leftJoin(
      shelfLocations,
      and(
        eq(shelfLocations.schoolId, copies.schoolId),
        eq(shelfLocations.id, copies.shelfLocationId),
      ),
    )
    .innerJoin(reportedByUsers, eq(reportedByUsers.id, damageReports.reportedBy))
    .leftJoin(resolvedByUsers, eq(resolvedByUsers.id, damageReports.resolvedBy))
    .where(
      and(eq(damageReports.schoolId, schoolId), eq(damageReports.id, reportId)),
    )
    .limit(1);

  return row ? mapDamageReportDto(row) : null;
}

export async function getDamageReport(
  db: FarabiDatabase,
  schoolId: string,
  reportId: string,
): Promise<DamageReportDto> {
  const report = await fetchDamageReportDtoById(db, schoolId, reportId);
  if (!report) {
    throw new AppError(
      404,
      "DAMAGE_REPORT_NOT_FOUND",
      "Hasar kaydı bulunamadı.",
    );
  }
  return report;
}

export async function listDamageReports(
  db: FarabiDatabase,
  schoolId: string,
  query: ListDamageReportsQuery,
): Promise<PaginatedDamageReportsResponse> {
  const baseConditions = buildBaseConditions(db, schoolId, query);
  const summaryWhere = and(...baseConditions);

  const listConditions = [...baseConditions];
  if (query.status) {
    listConditions.push(eq(damageReports.status, query.status));
  }
  const listWhere = and(...listConditions);

  const offset = (query.page - 1) * query.limit;

  const [[summaryRow], [countRow], rows] = await Promise.all([
    db
      .select({
        totalCount: sql<number>`count(*)::int`,
        openCount: sql<number>`count(*) filter (where ${damageReports.status} = 'open')::int`,
        underRepairCount: sql<number>`count(*) filter (where ${damageReports.status} = 'under_repair')::int`,
        repairedCount: sql<number>`count(*) filter (where ${damageReports.status} = 'repaired')::int`,
        withdrawnCount: sql<number>`count(*) filter (where ${damageReports.status} = 'withdrawn')::int`,
      })
      .from(damageReports)
      .where(summaryWhere),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(damageReports)
      .where(listWhere),
    db
      .select(DAMAGE_REPORT_SELECT_FIELDS)
      .from(damageReports)
      .innerJoin(
        copies,
        and(
          eq(copies.schoolId, damageReports.schoolId),
          eq(copies.id, damageReports.copyId),
        ),
      )
      .innerJoin(
        schoolMaterials,
        and(
          eq(schoolMaterials.schoolId, copies.schoolId),
          eq(schoolMaterials.id, copies.schoolMaterialId),
        ),
      )
      .innerJoin(
        catalogRecords,
        eq(catalogRecords.id, schoolMaterials.catalogRecordId),
      )
      .innerJoin(
        libraryUnits,
        and(
          eq(libraryUnits.schoolId, copies.schoolId),
          eq(libraryUnits.id, copies.unitId),
        ),
      )
      .leftJoin(
        shelfLocations,
        and(
          eq(shelfLocations.schoolId, copies.schoolId),
          eq(shelfLocations.id, copies.shelfLocationId),
        ),
      )
      .innerJoin(
        reportedByUsers,
        eq(reportedByUsers.id, damageReports.reportedBy),
      )
      .leftJoin(
        resolvedByUsers,
        eq(resolvedByUsers.id, damageReports.resolvedBy),
      )
      .where(listWhere)
      .orderBy(desc(damageReports.createdAt), desc(damageReports.id))
      .limit(query.limit)
      .offset(offset),
  ]);

  const total = Number(countRow?.total ?? 0);
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.limit);

  const summary: DamageReportSummary = {
    totalCount: Number(summaryRow?.totalCount ?? 0),
    openCount: Number(summaryRow?.openCount ?? 0),
    underRepairCount: Number(summaryRow?.underRepairCount ?? 0),
    repairedCount: Number(summaryRow?.repairedCount ?? 0),
    withdrawnCount: Number(summaryRow?.withdrawnCount ?? 0),
  };

  return {
    items: rows.map(mapDamageReportDto),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
    },
    summary,
  };
}

export async function listDamageReportsForExport(
  db: FarabiDatabase,
  schoolId: string,
  query: DamageReportsPdfQuery,
  limit = 500,
): Promise<{
  items: DamageReportDto[];
  totalMatched: number;
  summary: DamageReportSummary;
}> {
  const baseConditions = buildBaseConditions(db, schoolId, query);
  const summaryWhere = and(...baseConditions);

  const listConditions = [...baseConditions];
  if (query.status) {
    listConditions.push(eq(damageReports.status, query.status));
  }
  const listWhere = and(...listConditions);

  const [[summaryRow], [countRow], rows] = await Promise.all([
    db
      .select({
        totalCount: sql<number>`count(*)::int`,
        openCount: sql<number>`count(*) filter (where ${damageReports.status} = 'open')::int`,
        underRepairCount: sql<number>`count(*) filter (where ${damageReports.status} = 'under_repair')::int`,
        repairedCount: sql<number>`count(*) filter (where ${damageReports.status} = 'repaired')::int`,
        withdrawnCount: sql<number>`count(*) filter (where ${damageReports.status} = 'withdrawn')::int`,
      })
      .from(damageReports)
      .where(summaryWhere),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(damageReports)
      .where(listWhere),
    db
      .select(DAMAGE_REPORT_SELECT_FIELDS)
      .from(damageReports)
      .innerJoin(
        copies,
        and(
          eq(copies.schoolId, damageReports.schoolId),
          eq(copies.id, damageReports.copyId),
        ),
      )
      .innerJoin(
        schoolMaterials,
        and(
          eq(schoolMaterials.schoolId, copies.schoolId),
          eq(schoolMaterials.id, copies.schoolMaterialId),
        ),
      )
      .innerJoin(
        catalogRecords,
        eq(catalogRecords.id, schoolMaterials.catalogRecordId),
      )
      .innerJoin(
        libraryUnits,
        and(
          eq(libraryUnits.schoolId, copies.schoolId),
          eq(libraryUnits.id, copies.unitId),
        ),
      )
      .leftJoin(
        shelfLocations,
        and(
          eq(shelfLocations.schoolId, copies.schoolId),
          eq(shelfLocations.id, copies.shelfLocationId),
        ),
      )
      .innerJoin(
        reportedByUsers,
        eq(reportedByUsers.id, damageReports.reportedBy),
      )
      .leftJoin(
        resolvedByUsers,
        eq(resolvedByUsers.id, damageReports.resolvedBy),
      )
      .where(listWhere)
      .orderBy(desc(damageReports.createdAt), desc(damageReports.id))
      .limit(limit),
  ]);

  return {
    items: rows.map(mapDamageReportDto),
    totalMatched: Number(countRow?.total ?? 0),
    summary: {
      totalCount: Number(summaryRow?.totalCount ?? 0),
      openCount: Number(summaryRow?.openCount ?? 0),
      underRepairCount: Number(summaryRow?.underRepairCount ?? 0),
      repairedCount: Number(summaryRow?.repairedCount ?? 0),
      withdrawnCount: Number(summaryRow?.withdrawnCount ?? 0),
    },
  };
}

export async function createDamageReport(
  db: FarabiDatabase,
  actor: DamageReportActor,
  input: CreateDamageReportParsed,
): Promise<DamageReportMutationResponse> {
  try {
    return await transactionWithDeadlockRetry(db, async (tx) => {
      const now = new Date();
      const copyConditions: SQL[] = [
        eq(copies.schoolId, actor.schoolId),
        isNull(copies.deletedAt),
      ];
      if (input.copyId !== undefined) {
        copyConditions.push(eq(copies.id, input.copyId));
      } else if (input.assetNumber !== undefined) {
        copyConditions.push(eq(copies.assetNumber, input.assetNumber));
      }

      // Lock copy FOR UPDATE first (canonical lock hierarchy: copies -> damage_reports)
      const [copy] = await tx
        .select()
        .from(copies)
        .where(and(...copyConditions))
        .limit(1)
        .for("update");

      if (!copy) {
        throw new AppError(404, "COPY_NOT_FOUND", "Kitap nüshası bulunamadı.");
      }

      const [openLoan] = await tx
        .select({ id: loans.id })
        .from(loans)
        .where(
          and(
            eq(loans.schoolId, actor.schoolId),
            eq(loans.copyId, copy.id),
            isNull(loans.returnedAt),
          ),
        )
        .limit(1);

      if (openLoan || copy.loanStatus === "loaned") {
        throw new AppError(
          409,
          "COPY_ON_LOAN",
          "Ödünçte bulunan bir nüsha için önce iade işlemi yapılmalıdır.",
        );
      }

      if (copy.loanStatus === "reserved") {
        throw new AppError(
          409,
          "COPY_RESERVED",
          "Rezerve durumdaki bir nüsha için önce ilgili rezervasyon işlemi tamamlanmalı veya iptal edilmelidir.",
        );
      }

      if (copy.loanStatus === "lost") {
        throw new AppError(
          409,
          "COPY_LOST",
          "Kayıp durumdaki bir nüsha için hasar kaydı açılmadan önce nüshanın 'Bulundu' olarak güncellenmesi gerekir.",
        );
      }

      if (copy.loanStatus === "withdrawn") {
        throw new AppError(
          409,
          "COPY_ALREADY_WITHDRAWN",
          "Ayıklanmış (kullanım dışı) bir nüsha için yeni hasar kaydı açılamaz.",
        );
      }

      const [existingActive] = await tx
        .select({ id: damageReports.id })
        .from(damageReports)
        .where(
          and(
            eq(damageReports.schoolId, actor.schoolId),
            eq(damageReports.copyId, copy.id),
            isNull(damageReports.resolvedAt),
          ),
        )
        .limit(1);

      if (existingActive) {
        throw new AppError(
          409,
          "DAMAGE_REPORT_ALREADY_OPEN",
          "Bu nüsha için zaten açık bir hasar kaydı bulunuyor.",
        );
      }

      const nextCondition =
        input.initialStatus === "under_repair" ? "under_repair" : "damaged";

      await tx
        .update(copies)
        .set({
          condition: nextCondition,
          updatedAt: now,
        })
        .where(and(eq(copies.schoolId, actor.schoolId), eq(copies.id, copy.id)));

      const [inserted] = await tx
        .insert(damageReports)
        .values({
          schoolId: actor.schoolId,
          copyId: copy.id,
          reportedBy: actor.userId,
          severity: input.severity,
          damageType: input.damageType,
          status: input.initialStatus,
          description: input.description,
          resolutionNotes: null,
          resolvedAt: null,
          resolvedBy: null,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: damageReports.id });

      if (!inserted) {
        throw new AppError(
          500,
          "DAMAGE_REPORT_CREATE_FAILED",
          "Hasar kaydı oluşturulamadı.",
        );
      }

      await writeAuditLog(tx, {
        schoolId: actor.schoolId,
        actorUserId: actor.userId,
        action: "DAMAGE_REPORT_CREATED",
        entityType: "damage_report",
        entityId: inserted.id,
        metadataJson: {
          copyId: copy.id,
          assetNumber: copy.assetNumber,
          schoolMaterialId: copy.schoolMaterialId,
          severity: input.severity,
          damageType: input.damageType,
          status: input.initialStatus,
          source: "manual",
        },
      });

      const dto = await fetchDamageReportDtoById(tx, actor.schoolId, inserted.id);
      if (!dto) {
        throw new AppError(
          500,
          "DAMAGE_REPORT_CREATE_FAILED",
          "Oluşturulan hasar kaydı okunamadı.",
        );
      }

      return { report: dto, promotedReservation: null };
    });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      throw new AppError(
        409,
        "DAMAGE_REPORT_ALREADY_OPEN",
        "Bu nüsha için zaten açık bir hasar kaydı bulunuyor.",
      );
    }
    throw err;
  }
}

export async function updateDamageReport(
  db: FarabiDatabase,
  actor: DamageReportActor,
  reportId: string,
  input: UpdateDamageReportParsed,
): Promise<DamageReportMutationResponse> {
  return transactionWithDeadlockRetry(db, async (tx) => {
    const now = new Date();

    // Pre-read copyId so we can lock in canonical hierarchy: copies -> damage_reports -> school_materials -> reservations
    const [targetRef] = await tx
      .select({ id: damageReports.id, copyId: damageReports.copyId })
      .from(damageReports)
      .where(
        and(
          eq(damageReports.schoolId, actor.schoolId),
          eq(damageReports.id, reportId),
        ),
      )
      .limit(1);

    if (!targetRef) {
      throw new AppError(
        404,
        "DAMAGE_REPORT_NOT_FOUND",
        "Hasar kaydı bulunamadı.",
      );
    }

    const [copy] = await tx
      .select()
      .from(copies)
      .where(
        and(eq(copies.schoolId, actor.schoolId), eq(copies.id, targetRef.copyId)),
      )
      .limit(1)
      .for("update");

    const [report] = await tx
      .select()
      .from(damageReports)
      .where(
        and(
          eq(damageReports.schoolId, actor.schoolId),
          eq(damageReports.id, reportId),
        ),
      )
      .limit(1)
      .for("update");

    if (!report) {
      throw new AppError(
        404,
        "DAMAGE_REPORT_NOT_FOUND",
        "Hasar kaydı bulunamadı.",
      );
    }

    if (
      report.resolvedAt !== null ||
      report.status === "repaired" ||
      report.status === "withdrawn"
    ) {
      throw new AppError(
        409,
        "DAMAGE_REPORT_ALREADY_RESOLVED",
        "Kapatılmış bir hasar kaydı yeniden değiştirilemez.",
      );
    }

    if (!copy || copy.deletedAt !== null) {
      throw new AppError(
        409,
        "COPY_DELETED",
        "Pasife alınmış bir nüshanın hasar kaydı güncellenemez.",
      );
    }

    const [openLoan] = await tx
      .select({ id: loans.id })
      .from(loans)
      .where(
        and(
          eq(loans.schoolId, actor.schoolId),
          eq(loans.copyId, copy.id),
          isNull(loans.returnedAt),
        ),
      )
      .limit(1);

    if (openLoan || copy.loanStatus === "loaned") {
      throw new AppError(
        409,
        "COPY_ON_LOAN",
        "Üzerinde aktif ödünç kaydı bulunan bir nüsha üzerinde hasar güncellemesi veya ayıklama yapılamaz.",
      );
    }

    if (copy.loanStatus === "reserved") {
      throw new AppError(
        409,
        "COPY_RESERVED",
        "Rezerve durumdaki bir nüsha üzerinde hasar durumu güncellenemez.",
      );
    }

    if (copy.loanStatus === "lost") {
      throw new AppError(
        409,
        "COPY_LOST",
        "Kayıp durumdaki bir nüsha için önce 'Bulundu' işlemi yapılmalıdır.",
      );
    }

    if (copy.loanStatus === "withdrawn") {
      throw new AppError(
        409,
        "COPY_ALREADY_WITHDRAWN",
        "Ayıklanmış (kullanım dışı) bir nüshanın hasar kaydı güncellenemez.",
      );
    }

    const nextStatus = input.status ?? report.status;
    const isResolving = nextStatus === "repaired" || nextStatus === "withdrawn";

    const reportPatch: Partial<typeof damageReports.$inferInsert> = {
      status: nextStatus,
      updatedAt: now,
      ...(input.severity !== undefined ? { severity: input.severity } : {}),
      ...(input.damageType !== undefined
        ? { damageType: input.damageType }
        : {}),
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      ...(input.resolutionNotes !== undefined
        ? { resolutionNotes: input.resolutionNotes }
        : {}),
      ...(isResolving
        ? {
            resolvedAt: now,
            resolvedBy: actor.userId,
          }
        : {}),
    };

    await tx
      .update(damageReports)
      .set(reportPatch)
      .where(
        and(
          eq(damageReports.schoolId, actor.schoolId),
          eq(damageReports.id, report.id),
        ),
      );

    let promotedReservation: ReservationDto | null = null;
    let promotedReservationId: string | null = null;

    if (nextStatus === "open") {
      await tx
        .update(copies)
        .set({ condition: "damaged", updatedAt: now })
        .where(and(eq(copies.schoolId, actor.schoolId), eq(copies.id, copy.id)));
    } else if (nextStatus === "under_repair") {
      await tx
        .update(copies)
        .set({ condition: "under_repair", updatedAt: now })
        .where(and(eq(copies.schoolId, actor.schoolId), eq(copies.id, copy.id)));
    } else if (nextStatus === "repaired") {
      const [repairedCopy] = await tx
        .update(copies)
        .set({
          condition: "good",
          loanStatus: "available",
          updatedAt: now,
        })
        .where(and(eq(copies.schoolId, actor.schoolId), eq(copies.id, copy.id)))
        .returning();

      if (repairedCopy) {
        const lockedMaterials = await lockSchoolMaterialsInTx(
          tx,
          actor.schoolId,
          [repairedCopy.schoolMaterialId],
        );
        const promotedIds = await offerAvailableCopiesToQueueInTx(tx, {
          schoolId: actor.schoolId,
          actorUserId: actor.userId,
          lockedMaterials,
          copies: [repairedCopy],
          trigger: "damage_repaired",
        });
        const firstPromotedId = promotedIds[0] ?? null;
        if (firstPromotedId) {
          promotedReservationId = firstPromotedId;
          promotedReservation = await fetchReservationDtoById(
            tx,
            actor.schoolId,
            firstPromotedId,
          );
        }
      }
    } else if (nextStatus === "withdrawn") {
      await tx
        .update(copies)
        .set({
          loanStatus: "withdrawn",
          condition: "damaged",
          updatedAt: now,
        })
        .where(and(eq(copies.schoolId, actor.schoolId), eq(copies.id, copy.id)));
    }

    await writeAuditLog(tx, {
      schoolId: actor.schoolId,
      actorUserId: actor.userId,
      action: isResolving ? "DAMAGE_REPORT_RESOLVED" : "DAMAGE_REPORT_UPDATED",
      entityType: "damage_report",
      entityId: report.id,
      metadataJson: {
        copyId: copy.id,
        assetNumber: copy.assetNumber,
        schoolMaterialId: copy.schoolMaterialId,
        previousStatus: report.status,
        nextStatus,
        ...(promotedReservationId !== null ? { promotedReservationId } : {}),
      },
    });

    const dto = await fetchDamageReportDtoById(tx, actor.schoolId, report.id);
    if (!dto) {
      throw new AppError(
        404,
        "DAMAGE_REPORT_NOT_FOUND",
        "Hasar kaydı bulunamadı.",
      );
    }

    return { report: dto, promotedReservation };
  });
}
