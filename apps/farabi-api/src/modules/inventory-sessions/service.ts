import {
  COPY_LOAN_STATUS_LABELS_TR,
  readInventoryScanLabel,
  type CreateInventorySessionParsed,
  type InventoryMissingCopyDto,
  type InventoryReconcileResponse,
  type InventoryReconcileSkippedItem,
  type InventoryScanItemDto,
  type InventoryScanResult,
  type InventorySessionDto,
  type InventorySessionStatus,
  type InventorySessionSummary,
  type ListInventoryMissingQuery,
  type ListInventoryScansQuery,
  type ListInventorySessionsQuery,
  type PaginatedInventoryMissingResponse,
  type PaginatedInventoryScansResponse,
  type PaginatedInventorySessionsResponse,
  type RecordInventoryScanResponse,
  type UpdateInventorySessionInput,
} from "@farabi/shared";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  catalogRecords,
  copies,
  inventoryScans,
  inventorySessions,
  libraryUnits,
  schoolMaterials,
  shelfLocations,
  users,
  type FarabiDatabase,
} from "../../db/index";
import { transactionWithDeadlockRetry } from "../../db/transaction";
import { AppError } from "../../errors";
import {
  lockSchoolMaterialsInTx,
  offerAvailableCopiesToQueueInTx,
} from "../circulation/service";
import {
  escapeIlikePattern,
  searchMatches,
  writeAuditLog,
  type DbOrTx,
} from "../inventory-helpers";

export interface InventoryActor {
  readonly schoolId: string;
  readonly userId: string;
}

const startedByUser = alias(users, "inv_started_by_user");
const completedByUser = alias(users, "inv_completed_by_user");

function buildScopeLabel(params: {
  unitName: string | null;
  shelfCode: string | null;
  shelfLabel: string | null;
}): string {
  if (params.unitName && params.shelfCode) {
    return `${params.unitName} · Raf ${params.shelfCode}${params.shelfLabel ? ` (${params.shelfLabel})` : ""}`;
  }
  if (params.unitName) {
    return params.unitName;
  }
  return "Tüm Kütüphane";
}

function buildScopeCopyCondition(
  schoolId: string,
  session: { unitId: string | null; shelfLocationId: string | null },
): SQL {
  const conditions: SQL[] = [
    eq(copies.schoolId, schoolId),
    isNull(copies.deletedAt),
  ];
  if (session.shelfLocationId) {
    conditions.push(eq(copies.shelfLocationId, session.shelfLocationId));
  } else if (session.unitId) {
    conditions.push(eq(copies.unitId, session.unitId));
  }
  return and(...conditions)!;
}

function isCopyInSessionScope(
  session: { unitId: string | null; shelfLocationId: string | null },
  copy: { unitId: string; shelfLocationId: string | null },
): boolean {
  if (session.shelfLocationId) {
    return copy.shelfLocationId === session.shelfLocationId;
  }
  if (session.unitId) {
    return copy.unitId === session.unitId;
  }
  return true;
}

function formatScanFeedbackMessage(params: {
  result: InventoryScanResult;
  loanStatus: string | null;
  unitName: string | null;
  shelfCode: string | null;
  scopeLabel: string;
  isMisplaced: boolean;
}): string {
  const locationParts = [
    params.unitName,
    params.shelfCode ? `Raf ${params.shelfCode}` : null,
  ].filter(Boolean);
  const recordedLocation =
    locationParts.length > 0 ? locationParts.join(" · ") : "Rafsız";

  switch (params.result) {
    case "found":
      return `Rafta doğrulandı (${recordedLocation}).`;
    case "duplicate":
      return "Bu nüsha bu sayım oturumunda daha önce okutuldu.";
    case "misplaced":
      return `Yanlış raf! Kayıtlı konum: ${recordedLocation}. Beklenen kapsam: ${params.scopeLabel}.`;
    case "unexpected_status": {
      const statusLabel =
        params.loanStatus && params.loanStatus in COPY_LOAN_STATUS_LABELS_TR
          ? COPY_LOAN_STATUS_LABELS_TR[
              params.loanStatus as keyof typeof COPY_LOAN_STATUS_LABELS_TR
            ]
          : (params.loanStatus ?? "bilinmeyen durum");
      const base =
        params.loanStatus === "loaned"
          ? `Sistemde "${statusLabel}" görünüyor — kitap geri geldiyse Dolaşım Masası'ndan iade alın.`
          : params.loanStatus === "lost"
            ? `Sistemde "${statusLabel}" görünüyor — isterseniz "Bulundu Olarak Geri Al" ile düzeltebilirsiniz.`
            : `Sistemde "${statusLabel}" görünüyor.`;
      return params.isMisplaced
        ? `${base} Kayıtlı konum: ${recordedLocation}.`
        : base;
    }
    case "unregistered":
      return "Bu demirbaş barkodu okul kataloğunda kayıtlı değil.";
  }
}

/**
 * True for a copy without a scan in the session. The list of missing books and its counter share it.
 *
 * Keep it a fragment of its own: in a select from a single table, Drizzle writes the columns of a
 * field without their table. Inlined there, `copies.id` becomes "id", which the subquery takes for
 * the id of the scan. Nested fragments are left alone.
 */
function copyNotScanned(schoolId: string, sessionId: string): SQL {
  return sql`not exists (
    select 1 from ${inventoryScans} s
    where s.school_id = ${schoolId}
      and s.session_id = ${sessionId}
      and s.copy_id = ${copies.id}
  )`;
}

export async function computeSessionSummaryInTx(
  db: DbOrTx,
  schoolId: string,
  session: {
    id: string;
    unitId: string | null;
    shelfLocationId: string | null;
  },
): Promise<InventorySessionSummary> {
  const scopeWhere = buildScopeCopyCondition(schoolId, session);

  const [copyCounts] = await db
    .select({
      expectedCount: sql<number>`count(*) filter (where ${copies.loanStatus} = 'available')::int`,
      onLoanCount: sql<number>`count(*) filter (where ${copies.loanStatus} = 'loaned')::int`,
      missingCount: sql<number>`count(*) filter (
        where ${copies.loanStatus} = 'available' and ${copyNotScanned(schoolId, session.id)}
      )::int`,
    })
    .from(copies)
    .where(scopeWhere);

  const [scanCounts] = await db
    .select({
      foundCount: sql<number>`count(distinct ${inventoryScans.copyId}) filter (where ${inventoryScans.result} = 'found')::int`,
      misplacedCount: sql<number>`count(distinct ${inventoryScans.copyId}) filter (where ${inventoryScans.result} = 'misplaced')::int`,
      unexpectedStatusCount: sql<number>`count(distinct ${inventoryScans.copyId}) filter (where ${inventoryScans.result} = 'unexpected_status')::int`,
      unregisteredCount: sql<number>`count(*) filter (where ${inventoryScans.result} = 'unregistered')::int`,
      duplicateCount: sql<number>`count(*) filter (where ${inventoryScans.result} = 'duplicate')::int`,
      totalScanEvents: sql<number>`count(*)::int`,
    })
    .from(inventoryScans)
    .where(
      and(
        eq(inventoryScans.schoolId, schoolId),
        eq(inventoryScans.sessionId, session.id),
      ),
    );

  return {
    expectedCount: Number(copyCounts?.expectedCount ?? 0),
    foundCount: Number(scanCounts?.foundCount ?? 0),
    missingCount: Number(copyCounts?.missingCount ?? 0),
    onLoanCount: Number(copyCounts?.onLoanCount ?? 0),
    misplacedCount: Number(scanCounts?.misplacedCount ?? 0),
    unexpectedStatusCount: Number(scanCounts?.unexpectedStatusCount ?? 0),
    unregisteredCount: Number(scanCounts?.unregisteredCount ?? 0),
    duplicateCount: Number(scanCounts?.duplicateCount ?? 0),
    totalScanEvents: Number(scanCounts?.totalScanEvents ?? 0),
  };
}

function isClosedStatus(status: InventorySessionStatus): boolean {
  return status === "completed" || status === "cancelled";
}

function zeroSummary(): InventorySessionSummary {
  return {
    expectedCount: 0,
    foundCount: 0,
    missingCount: 0,
    onLoanCount: 0,
    misplacedCount: 0,
    unexpectedStatusCount: 0,
    unregisteredCount: 0,
    duplicateCount: 0,
    totalScanEvents: 0,
  };
}

async function fetchSessionRow(
  db: DbOrTx,
  schoolId: string,
  sessionId: string,
) {
  const [row] = await db
    .select({
      id: inventorySessions.id,
      title: inventorySessions.title,
      status: inventorySessions.status,
      unitId: inventorySessions.unitId,
      unitName: libraryUnits.name,
      shelfLocationId: inventorySessions.shelfLocationId,
      shelfCode: shelfLocations.code,
      shelfLabel: shelfLocations.label,
      scopeLabel: inventorySessions.scopeLabel,
      startedByName: startedByUser.fullName,
      completedByName: completedByUser.fullName,
      startedAt: inventorySessions.startedAt,
      pausedAt: inventorySessions.pausedAt,
      completedAt: inventorySessions.completedAt,
      summaryJson: inventorySessions.summaryJson,
    })
    .from(inventorySessions)
    .innerJoin(startedByUser, eq(startedByUser.id, inventorySessions.startedBy))
    .leftJoin(
      completedByUser,
      eq(completedByUser.id, inventorySessions.completedBy),
    )
    .leftJoin(
      libraryUnits,
      and(
        eq(libraryUnits.id, inventorySessions.unitId),
        eq(libraryUnits.schoolId, inventorySessions.schoolId),
      ),
    )
    .leftJoin(
      shelfLocations,
      and(
        eq(shelfLocations.id, inventorySessions.shelfLocationId),
        eq(shelfLocations.schoolId, inventorySessions.schoolId),
      ),
    )
    .where(
      and(
        eq(inventorySessions.id, sessionId),
        eq(inventorySessions.schoolId, schoolId),
      ),
    )
    .limit(1);

  return row ?? null;
}

function mapSessionDto(
  row: NonNullable<Awaited<ReturnType<typeof fetchSessionRow>>>,
  summary: InventorySessionSummary,
): InventorySessionDto {
  return {
    id: row.id,
    title: row.title ?? null,
    status: row.status,
    unitId: row.unitId ?? null,
    unitName: row.unitName ?? null,
    shelfLocationId: row.shelfLocationId ?? null,
    shelfCode: row.shelfCode ?? null,
    shelfLabel: row.shelfLabel ?? null,
    scopeLabel:
      row.scopeLabel ??
      buildScopeLabel({
        unitName: row.unitName ?? null,
        shelfCode: row.shelfCode ?? null,
        shelfLabel: row.shelfLabel ?? null,
      }),
    startedByName: row.startedByName,
    completedByName: row.completedByName ?? null,
    startedAt: row.startedAt.toISOString(),
    pausedAt: row.pausedAt ? row.pausedAt.toISOString() : null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    summary,
  };
}

export async function createInventorySession(
  db: FarabiDatabase,
  actor: InventoryActor,
  input: CreateInventorySessionParsed,
): Promise<InventorySessionDto> {
  const { schoolId, userId } = actor;
  const sessionId = await transactionWithDeadlockRetry(db, async (tx) => {
    let resolvedUnitId: string | null = null;
    let resolvedShelfId: string | null = null;
    let unitName: string | null = null;
    let shelfCode: string | null = null;
    let shelfLabel: string | null = null;

    if (input.shelfLocationId) {
      const [shelf] = await tx
        .select({
          id: shelfLocations.id,
          code: shelfLocations.code,
          label: shelfLocations.label,
          isActive: shelfLocations.isActive,
          libraryUnitId: shelfLocations.libraryUnitId,
          unitName: libraryUnits.name,
          unitIsActive: libraryUnits.isActive,
        })
        .from(shelfLocations)
        .innerJoin(
          libraryUnits,
          and(
            eq(libraryUnits.id, shelfLocations.libraryUnitId),
            eq(libraryUnits.schoolId, shelfLocations.schoolId),
          ),
        )
        .where(
          and(
            eq(shelfLocations.id, input.shelfLocationId),
            eq(shelfLocations.schoolId, schoolId),
          ),
        )
        .limit(1);

      if (!shelf) {
        throw new AppError(
          404,
          "SHELF_NOT_FOUND",
          "Seçilen fiziksel raf okulunuzda bulunamadı.",
        );
      }
      if (!shelf.isActive) {
        throw new AppError(
          422,
          "SHELF_INACTIVE",
          "Pasif durumdaki bir raf için sayım oturumu başlatılamaz.",
        );
      }
      if (!shelf.unitIsActive) {
        throw new AppError(
          422,
          "UNIT_INACTIVE",
          "Pasif durumdaki bir birimin rafı için sayım oturumu başlatılamaz.",
        );
      }
      if (input.unitId && input.unitId !== shelf.libraryUnitId) {
        throw new AppError(
          422,
          "SCOPE_MISMATCH",
          "Seçilen raf, belirtilen kütüphane birimine ait değil.",
        );
      }

      resolvedUnitId = shelf.libraryUnitId;
      resolvedShelfId = shelf.id;
      unitName = shelf.unitName;
      shelfCode = shelf.code;
      shelfLabel = shelf.label ?? null;
    } else if (input.unitId) {
      const [unit] = await tx
        .select({
          id: libraryUnits.id,
          name: libraryUnits.name,
          isActive: libraryUnits.isActive,
        })
        .from(libraryUnits)
        .where(
          and(
            eq(libraryUnits.id, input.unitId),
            eq(libraryUnits.schoolId, schoolId),
          ),
        )
        .limit(1);

      if (!unit) {
        throw new AppError(
          404,
          "UNIT_NOT_FOUND",
          "Seçilen kütüphane birimi okulunuzda bulunamadı.",
        );
      }
      if (!unit.isActive) {
        throw new AppError(
          422,
          "UNIT_INACTIVE",
          "Pasif durumdaki bir birim için sayım oturumu başlatılamaz.",
        );
      }

      resolvedUnitId = unit.id;
      unitName = unit.name;
    }

    const scopeLabel = buildScopeLabel({ unitName, shelfCode, shelfLabel });
    const title = input.title && input.title.length > 0 ? input.title : null;

    const [inserted] = await tx
      .insert(inventorySessions)
      .values({
        schoolId,
        unitId: resolvedUnitId,
        shelfLocationId: resolvedShelfId,
        title,
        scopeLabel,
        startedBy: userId,
        status: "in_progress",
      })
      .returning({ id: inventorySessions.id });

    if (!inserted) {
      throw new AppError(
        500,
        "INVENTORY_SESSION_CREATE_FAILED",
        "Sayım oturumu oluşturulamadı.",
      );
    }

    await writeAuditLog(tx, {
      schoolId,
      actorUserId: userId,
      action: "INVENTORY_SESSION_STARTED",
      entityType: "inventory_session",
      entityId: inserted.id,
      metadataJson: {
        scopeLabel,
        ...(resolvedUnitId ? { unitId: resolvedUnitId } : {}),
        ...(resolvedShelfId ? { shelfLocationId: resolvedShelfId } : {}),
      },
    });

    return inserted.id;
  });

  return getInventorySession(db, schoolId, sessionId);
}

export async function listInventorySessions(
  db: FarabiDatabase,
  schoolId: string,
  query: ListInventorySessionsQuery,
): Promise<PaginatedInventorySessionsResponse> {
  const conditions: SQL[] = [eq(inventorySessions.schoolId, schoolId)];
  if (query.status) {
    conditions.push(eq(inventorySessions.status, query.status));
  }
  const whereClause = and(...conditions);

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(inventorySessions)
    .where(whereClause);

  const total = Number(countRow?.total ?? 0);
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.limit);
  const offset = (query.page - 1) * query.limit;

  const rows = await db
    .select({
      id: inventorySessions.id,
      title: inventorySessions.title,
      status: inventorySessions.status,
      unitId: inventorySessions.unitId,
      unitName: libraryUnits.name,
      shelfLocationId: inventorySessions.shelfLocationId,
      shelfCode: shelfLocations.code,
      shelfLabel: shelfLocations.label,
      scopeLabel: inventorySessions.scopeLabel,
      startedByName: startedByUser.fullName,
      completedByName: completedByUser.fullName,
      startedAt: inventorySessions.startedAt,
      pausedAt: inventorySessions.pausedAt,
      completedAt: inventorySessions.completedAt,
      summaryJson: inventorySessions.summaryJson,
    })
    .from(inventorySessions)
    .innerJoin(startedByUser, eq(startedByUser.id, inventorySessions.startedBy))
    .leftJoin(
      completedByUser,
      eq(completedByUser.id, inventorySessions.completedBy),
    )
    .leftJoin(
      libraryUnits,
      and(
        eq(libraryUnits.id, inventorySessions.unitId),
        eq(libraryUnits.schoolId, inventorySessions.schoolId),
      ),
    )
    .leftJoin(
      shelfLocations,
      and(
        eq(shelfLocations.id, inventorySessions.shelfLocationId),
        eq(shelfLocations.schoolId, inventorySessions.schoolId),
      ),
    )
    .where(whereClause)
    .orderBy(desc(inventorySessions.startedAt), desc(inventorySessions.id))
    .limit(query.limit)
    .offset(offset);

  const items = await Promise.all(
    rows.map(async (row) => {
      const summary =
        isClosedStatus(row.status) && row.summaryJson
          ? row.summaryJson
          : await computeSessionSummaryInTx(db, schoolId, row);
      return mapSessionDto(row, summary);
    }),
  );

  return {
    items,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
    },
  };
}

export async function getInventorySession(
  db: DbOrTx,
  schoolId: string,
  sessionId: string,
): Promise<InventorySessionDto> {
  const row = await fetchSessionRow(db, schoolId, sessionId);
  if (!row) {
    throw new AppError(
      404,
      "INVENTORY_SESSION_NOT_FOUND",
      "Sayım oturumu bulunamadı.",
    );
  }
  const summary =
    isClosedStatus(row.status) && row.summaryJson
      ? row.summaryJson
      : await computeSessionSummaryInTx(db, schoolId, row);
  return mapSessionDto(row, summary);
}

export async function transitionInventorySession(
  db: FarabiDatabase,
  actor: InventoryActor,
  sessionId: string,
  action: UpdateInventorySessionInput["action"],
): Promise<InventorySessionDto> {
  const { schoolId, userId } = actor;

  await transactionWithDeadlockRetry(db, async (tx) => {
    const [session] = await tx
      .select()
      .from(inventorySessions)
      .where(
        and(
          eq(inventorySessions.id, sessionId),
          eq(inventorySessions.schoolId, schoolId),
        ),
      )
      .for("update")
      .limit(1);

    if (!session) {
      throw new AppError(
        404,
        "INVENTORY_SESSION_NOT_FOUND",
        "Sayım oturumu bulunamadı.",
      );
    }

    const now = new Date();
    if (action === "pause") {
      if (session.status !== "in_progress") {
        throw new AppError(
          409,
          "INVENTORY_SESSION_INVALID_TRANSITION",
          "Yalnızca devam eden bir sayım oturumu duraklatılabilir.",
        );
      }
      await tx
        .update(inventorySessions)
        .set({ status: "paused", pausedAt: now })
        .where(
          and(
            eq(inventorySessions.id, sessionId),
            eq(inventorySessions.schoolId, schoolId),
          ),
        );
      await writeAuditLog(tx, {
        schoolId,
        actorUserId: userId,
        action: "INVENTORY_SESSION_PAUSED",
        entityType: "inventory_session",
        entityId: sessionId,
      });
    } else if (action === "resume") {
      if (session.status !== "paused") {
        throw new AppError(
          409,
          "INVENTORY_SESSION_INVALID_TRANSITION",
          "Yalnızca duraklatılmış bir sayım oturumu sürdürülebilir.",
        );
      }
      await tx
        .update(inventorySessions)
        .set({ status: "in_progress", pausedAt: null })
        .where(
          and(
            eq(inventorySessions.id, sessionId),
            eq(inventorySessions.schoolId, schoolId),
          ),
        );
      await writeAuditLog(tx, {
        schoolId,
        actorUserId: userId,
        action: "INVENTORY_SESSION_RESUMED",
        entityType: "inventory_session",
        entityId: sessionId,
      });
    } else {
      // complete or cancel: freeze summary, NEVER mutate copies or loans.
      if (isClosedStatus(session.status)) {
        throw new AppError(
          409,
          "INVENTORY_SESSION_INVALID_TRANSITION",
          "Bu sayım oturumu zaten kapatılmış.",
        );
      }
      const nextStatus: InventorySessionStatus =
        action === "complete" ? "completed" : "cancelled";
      const summary = await computeSessionSummaryInTx(tx, schoolId, session);
      await tx
        .update(inventorySessions)
        .set({
          status: nextStatus,
          pausedAt: null,
          completedAt: now,
          completedBy: userId,
          summaryJson: summary,
        })
        .where(
          and(
            eq(inventorySessions.id, sessionId),
            eq(inventorySessions.schoolId, schoolId),
          ),
        );
      await writeAuditLog(tx, {
        schoolId,
        actorUserId: userId,
        action:
          nextStatus === "completed"
            ? "INVENTORY_SESSION_COMPLETED"
            : "INVENTORY_SESSION_CANCELLED",
        entityType: "inventory_session",
        entityId: sessionId,
        metadataJson: { summary },
      });
    }
  });

  return getInventorySession(db, schoolId, sessionId);
}

export async function recordInventoryScan(
  db: FarabiDatabase,
  actor: InventoryActor,
  sessionId: string,
  rawCode: string,
): Promise<RecordInventoryScanResponse> {
  const label = readInventoryScanLabel(rawCode);
  if (!label.ok) {
    throw new AppError(422, "INVALID_INVENTORY_BARCODE", label.message);
  }
  const assetNumber = label.assetNumber;
  const { schoolId, userId } = actor;

  return transactionWithDeadlockRetry(db, async (tx) => {
    const [session] = await tx
      .select({
        id: inventorySessions.id,
        status: inventorySessions.status,
        unitId: inventorySessions.unitId,
        shelfLocationId: inventorySessions.shelfLocationId,
        scopeLabel: inventorySessions.scopeLabel,
      })
      .from(inventorySessions)
      .where(
        and(
          eq(inventorySessions.id, sessionId),
          eq(inventorySessions.schoolId, schoolId),
        ),
      )
      .for("update")
      .limit(1);

    if (!session) {
      throw new AppError(
        404,
        "INVENTORY_SESSION_NOT_FOUND",
        "Sayım oturumu bulunamadı.",
      );
    }
    if (session.status === "paused") {
      throw new AppError(
        409,
        "INVENTORY_SESSION_PAUSED",
        "Sayım oturumu duraklatıldı. Okutmaya devam etmek için oturumu sürdürün.",
      );
    }
    if (isClosedStatus(session.status)) {
      throw new AppError(
        409,
        "INVENTORY_SESSION_CLOSED",
        "Kapatılmış bir sayım oturumuna yeni okutma eklenemez.",
      );
    }

    const [copy] = await tx
      .select({
        id: copies.id,
        unitId: copies.unitId,
        unitName: libraryUnits.name,
        shelfLocationId: copies.shelfLocationId,
        shelfCode: shelfLocations.code,
        loanStatus: copies.loanStatus,
        materialTitle: catalogRecords.title,
        materialAuthor: catalogRecords.author,
      })
      .from(copies)
      .innerJoin(
        schoolMaterials,
        and(
          eq(schoolMaterials.id, copies.schoolMaterialId),
          eq(schoolMaterials.schoolId, copies.schoolId),
        ),
      )
      .innerJoin(
        catalogRecords,
        eq(catalogRecords.id, schoolMaterials.catalogRecordId),
      )
      .innerJoin(
        libraryUnits,
        and(
          eq(libraryUnits.id, copies.unitId),
          eq(libraryUnits.schoolId, copies.schoolId),
        ),
      )
      .leftJoin(
        shelfLocations,
        and(
          eq(shelfLocations.id, copies.shelfLocationId),
          eq(shelfLocations.schoolId, copies.schoolId),
        ),
      )
      .where(
        and(
          eq(copies.schoolId, schoolId),
          eq(copies.assetNumber, assetNumber),
          isNull(copies.deletedAt),
        ),
      )
      .limit(1);

    let result: InventoryScanResult;
    let isMisplaced = false;

    if (!copy) {
      result = "unregistered";
    } else {
      isMisplaced = !isCopyInSessionScope(session, copy);
      const [existingScan] = await tx
        .select({ id: inventoryScans.id })
        .from(inventoryScans)
        .where(
          and(
            eq(inventoryScans.schoolId, schoolId),
            eq(inventoryScans.sessionId, sessionId),
            eq(inventoryScans.copyId, copy.id),
          ),
        )
        .limit(1);

      if (existingScan) {
        result = "duplicate";
      } else if (copy.loanStatus !== "available") {
        result = "unexpected_status";
      } else if (isMisplaced) {
        result = "misplaced";
      } else {
        result = "found";
      }
    }

    const [inserted] = await tx
      .insert(inventoryScans)
      .values({
        schoolId,
        sessionId,
        copyId: copy?.id ?? null,
        scannedCode: assetNumber,
        result,
        copyLoanStatusAtScan: copy?.loanStatus ?? null,
        copyShelfCodeAtScan: copy?.shelfCode ?? null,
        copyUnitNameAtScan: copy?.unitName ?? null,
        scannedBy: userId,
      })
      .returning();

    const [scanner] = await tx
      .select({ fullName: users.fullName })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const scopeLabel = session.scopeLabel ?? "Tüm Kütüphane";
    const summary = await computeSessionSummaryInTx(tx, schoolId, session);

    return {
      scan: {
        id: inserted!.id,
        sessionId,
        copyId: copy?.id ?? null,
        scannedCode: assetNumber,
        result,
        copyLoanStatusAtScan: copy?.loanStatus ?? null,
        copyShelfCodeAtScan: copy?.shelfCode ?? null,
        copyUnitNameAtScan: copy?.unitName ?? null,
        materialTitle: copy?.materialTitle ?? null,
        materialAuthor: copy?.materialAuthor ?? null,
        currentLoanStatus: copy?.loanStatus ?? null,
        currentShelfCode: copy?.shelfCode ?? null,
        currentUnitName: copy?.unitName ?? null,
        isMisplaced,
        scannedByName: scanner?.fullName ?? "",
        scannedAt: inserted!.scannedAt.toISOString(),
        feedbackMessage: formatScanFeedbackMessage({
          result,
          loanStatus: copy?.loanStatus ?? null,
          unitName: copy?.unitName ?? null,
          shelfCode: copy?.shelfCode ?? null,
          scopeLabel,
          isMisplaced,
        }),
      },
      summary,
    };
  });
}

export async function listInventoryScans(
  db: DbOrTx,
  schoolId: string,
  sessionId: string,
  query: ListInventoryScansQuery,
): Promise<PaginatedInventoryScansResponse> {
  const [session] = await db
    .select({
      id: inventorySessions.id,
      unitId: inventorySessions.unitId,
      shelfLocationId: inventorySessions.shelfLocationId,
      scopeLabel: inventorySessions.scopeLabel,
    })
    .from(inventorySessions)
    .where(
      and(
        eq(inventorySessions.id, sessionId),
        eq(inventorySessions.schoolId, schoolId),
      ),
    )
    .limit(1);

  if (!session) {
    throw new AppError(
      404,
      "INVENTORY_SESSION_NOT_FOUND",
      "Sayım oturumu bulunamadı.",
    );
  }

  const conditions: SQL[] = [
    eq(inventoryScans.schoolId, schoolId),
    eq(inventoryScans.sessionId, sessionId),
  ];
  if (query.result) {
    conditions.push(eq(inventoryScans.result, query.result));
  }
  const whereClause = and(...conditions);

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(inventoryScans)
    .where(whereClause);

  const total = Number(countRow?.total ?? 0);
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.limit);
  const offset = (query.page - 1) * query.limit;

  const rows = await db
    .select({
      id: inventoryScans.id,
      sessionId: inventoryScans.sessionId,
      copyId: inventoryScans.copyId,
      scannedCode: inventoryScans.scannedCode,
      result: inventoryScans.result,
      copyLoanStatusAtScan: inventoryScans.copyLoanStatusAtScan,
      copyShelfCodeAtScan: inventoryScans.copyShelfCodeAtScan,
      copyUnitNameAtScan: inventoryScans.copyUnitNameAtScan,
      scannedAt: inventoryScans.scannedAt,
      scannedByName: users.fullName,
      materialTitle: catalogRecords.title,
      materialAuthor: catalogRecords.author,
      currentLoanStatus: copies.loanStatus,
      currentUnitId: copies.unitId,
      currentShelfLocationId: copies.shelfLocationId,
      currentShelfCode: shelfLocations.code,
      currentUnitName: libraryUnits.name,
    })
    .from(inventoryScans)
    .innerJoin(users, eq(users.id, inventoryScans.scannedBy))
    .leftJoin(
      copies,
      and(
        eq(copies.id, inventoryScans.copyId),
        eq(copies.schoolId, inventoryScans.schoolId),
      ),
    )
    .leftJoin(
      schoolMaterials,
      and(
        eq(schoolMaterials.id, copies.schoolMaterialId),
        eq(schoolMaterials.schoolId, copies.schoolId),
      ),
    )
    .leftJoin(
      catalogRecords,
      eq(catalogRecords.id, schoolMaterials.catalogRecordId),
    )
    .leftJoin(
      shelfLocations,
      and(
        eq(shelfLocations.id, copies.shelfLocationId),
        eq(shelfLocations.schoolId, copies.schoolId),
      ),
    )
    .leftJoin(
      libraryUnits,
      and(
        eq(libraryUnits.id, copies.unitId),
        eq(libraryUnits.schoolId, copies.schoolId),
      ),
    )
    .where(whereClause)
    .orderBy(desc(inventoryScans.scannedAt), desc(inventoryScans.id))
    .limit(query.limit)
    .offset(offset);

  const scopeLabel = session.scopeLabel ?? "Tüm Kütüphane";
  const items: InventoryScanItemDto[] = rows.map((row) => {
    const isMisplaced =
      row.copyId !== null && row.currentUnitId !== null
        ? !isCopyInSessionScope(session, {
            unitId: row.currentUnitId,
            shelfLocationId: row.currentShelfLocationId,
          })
        : false;
    return {
      id: row.id,
      sessionId: row.sessionId,
      copyId: row.copyId ?? null,
      scannedCode: row.scannedCode,
      result: row.result,
      copyLoanStatusAtScan: row.copyLoanStatusAtScan ?? null,
      copyShelfCodeAtScan: row.copyShelfCodeAtScan ?? null,
      copyUnitNameAtScan: row.copyUnitNameAtScan ?? null,
      materialTitle: row.materialTitle ?? null,
      materialAuthor: row.materialAuthor ?? null,
      currentLoanStatus: row.currentLoanStatus ?? null,
      currentShelfCode: row.currentShelfCode ?? null,
      currentUnitName: row.currentUnitName ?? null,
      isMisplaced,
      scannedByName: row.scannedByName,
      scannedAt: row.scannedAt.toISOString(),
      feedbackMessage: formatScanFeedbackMessage({
        result: row.result,
        loanStatus: row.currentLoanStatus ?? row.copyLoanStatusAtScan ?? null,
        unitName: row.currentUnitName ?? row.copyUnitNameAtScan ?? null,
        shelfCode: row.currentShelfCode ?? row.copyShelfCodeAtScan ?? null,
        scopeLabel,
        isMisplaced,
      }),
    };
  });

  return {
    items,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
    },
  };
}

export async function listInventoryMissingCopies(
  db: DbOrTx,
  schoolId: string,
  sessionId: string,
  query: ListInventoryMissingQuery,
): Promise<PaginatedInventoryMissingResponse> {
  const [session] = await db
    .select({
      id: inventorySessions.id,
      unitId: inventorySessions.unitId,
      shelfLocationId: inventorySessions.shelfLocationId,
    })
    .from(inventorySessions)
    .where(
      and(
        eq(inventorySessions.id, sessionId),
        eq(inventorySessions.schoolId, schoolId),
      ),
    )
    .limit(1);

  if (!session) {
    throw new AppError(
      404,
      "INVENTORY_SESSION_NOT_FOUND",
      "Sayım oturumu bulunamadı.",
    );
  }

  const conditions: SQL[] = [
    buildScopeCopyCondition(schoolId, session),
    eq(copies.loanStatus, "available"),
    copyNotScanned(schoolId, sessionId),
  ];

  if (query.q && query.q.length > 0) {
    const containsPattern = `%${escapeIlikePattern(query.q)}%`;
    const searchCond = or(
      searchMatches(copies.assetNumber, containsPattern),
      inArray(
        catalogRecords.id,
        db
          .select({ id: catalogRecords.id })
          .from(catalogRecords)
          .where(searchMatches(catalogRecords.title, containsPattern)),
      ),
    );
    if (searchCond) {
      conditions.push(searchCond);
    }
  }

  const whereClause = and(...conditions);

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(copies)
    .innerJoin(
      schoolMaterials,
      and(
        eq(schoolMaterials.id, copies.schoolMaterialId),
        eq(schoolMaterials.schoolId, copies.schoolId),
      ),
    )
    .innerJoin(
      catalogRecords,
      eq(catalogRecords.id, schoolMaterials.catalogRecordId),
    )
    .where(whereClause);

  const total = Number(countRow?.total ?? 0);
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.limit);
  const offset = (query.page - 1) * query.limit;

  const rows = await db
    .select({
      copyId: copies.id,
      schoolMaterialId: copies.schoolMaterialId,
      assetNumber: copies.assetNumber,
      materialTitle: catalogRecords.title,
      materialAuthor: catalogRecords.author,
      unitName: libraryUnits.name,
      shelfCode: shelfLocations.code,
      shelfLabel: shelfLocations.label,
      loanStatus: copies.loanStatus,
    })
    .from(copies)
    .innerJoin(
      schoolMaterials,
      and(
        eq(schoolMaterials.id, copies.schoolMaterialId),
        eq(schoolMaterials.schoolId, copies.schoolId),
      ),
    )
    .innerJoin(
      catalogRecords,
      eq(catalogRecords.id, schoolMaterials.catalogRecordId),
    )
    .innerJoin(
      libraryUnits,
      and(
        eq(libraryUnits.id, copies.unitId),
        eq(libraryUnits.schoolId, copies.schoolId),
      ),
    )
    .leftJoin(
      shelfLocations,
      and(
        eq(shelfLocations.id, copies.shelfLocationId),
        eq(shelfLocations.schoolId, copies.schoolId),
      ),
    )
    .where(whereClause)
    .orderBy(asc(shelfLocations.code), asc(copies.assetNumber))
    .limit(query.limit)
    .offset(offset);

  const items: InventoryMissingCopyDto[] = rows.map((row) => ({
    copyId: row.copyId,
    schoolMaterialId: row.schoolMaterialId,
    assetNumber: row.assetNumber,
    materialTitle: row.materialTitle,
    materialAuthor: row.materialAuthor ?? null,
    unitName: row.unitName,
    shelfCode: row.shelfCode ?? null,
    shelfLabel: row.shelfLabel ?? null,
    loanStatus: row.loanStatus,
  }));

  return {
    items,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
    },
  };
}

export async function reconcileMarkMissingLost(
  db: FarabiDatabase,
  actor: InventoryActor,
  sessionId: string,
  copyIds: string[],
): Promise<InventoryReconcileResponse> {
  const { schoolId, userId } = actor;
  const sortedIds = [...new Set(copyIds)].sort();

  return transactionWithDeadlockRetry(db, async (tx) => {
    const [session] = await tx
      .select()
      .from(inventorySessions)
      .where(
        and(
          eq(inventorySessions.id, sessionId),
          eq(inventorySessions.schoolId, schoolId),
        ),
      )
      .for("share")
      .limit(1);

    if (!session) {
      throw new AppError(
        404,
        "INVENTORY_SESSION_NOT_FOUND",
        "Sayım oturumu bulunamadı.",
      );
    }
    if (isClosedStatus(session.status)) {
      throw new AppError(
        409,
        "INVENTORY_SESSION_CLOSED",
        "Kapatılmış bir sayım oturumunda düzeltme yapılamaz.",
      );
    }

    const lockedCopies = await tx
      .select()
      .from(copies)
      .where(
        and(
          eq(copies.schoolId, schoolId),
          inArray(copies.id, sortedIds),
          isNull(copies.deletedAt),
        ),
      )
      .orderBy(asc(copies.id))
      .for("update");

    const scannedRows = await tx
      .selectDistinct({ copyId: inventoryScans.copyId })
      .from(inventoryScans)
      .where(
        and(
          eq(inventoryScans.schoolId, schoolId),
          eq(inventoryScans.sessionId, sessionId),
          isNotNull(inventoryScans.copyId),
          inArray(inventoryScans.copyId, sortedIds),
        ),
      );
    const scannedSet = new Set(scannedRows.map((r) => r.copyId));
    const foundMap = new Map(lockedCopies.map((c) => [c.id, c]));

    const updatedIds: string[] = [];
    const skipped: InventoryReconcileSkippedItem[] = [];
    const now = new Date();

    for (const id of sortedIds) {
      const copy = foundMap.get(id);
      if (!copy) {
        skipped.push({
          copyId: id,
          assetNumber: null,
          reason: "Nüsha bulunamadı veya silinmiş.",
        });
        continue;
      }
      if (!isCopyInSessionScope(session, copy)) {
        skipped.push({
          copyId: id,
          assetNumber: copy.assetNumber,
          reason: "Nüsha bu sayım oturumunun kapsamında değil.",
        });
        continue;
      }
      if (scannedSet.has(id)) {
        skipped.push({
          copyId: id,
          assetNumber: copy.assetNumber,
          reason: "Bu nüsha sayım sırasında zaten okutulmuş.",
        });
        continue;
      }
      if (copy.loanStatus !== "available") {
        skipped.push({
          copyId: id,
          assetNumber: copy.assetNumber,
          reason: `Nüsha durumu "${COPY_LOAN_STATUS_LABELS_TR[copy.loanStatus]}" olduğu için kayıp işaretlenemedi.`,
        });
        continue;
      }

      await tx
        .update(copies)
        .set({ loanStatus: "lost", updatedAt: now })
        .where(and(eq(copies.id, id), eq(copies.schoolId, schoolId)));
      updatedIds.push(id);
    }

    if (updatedIds.length > 0) {
      await writeAuditLog(tx, {
        schoolId,
        actorUserId: userId,
        action: "INVENTORY_RECONCILE_MARK_LOST",
        entityType: "inventory_session",
        entityId: sessionId,
        metadataJson: {
          updatedCount: updatedIds.length,
          copyIds: updatedIds,
        },
      });
    }

    const summary = await computeSessionSummaryInTx(tx, schoolId, session);
    return { updatedIds, skipped, summary };
  });
}

export async function reconcileMoveCopiesToShelf(
  db: FarabiDatabase,
  actor: InventoryActor,
  sessionId: string,
  input: { copyIds: string[]; targetShelfId?: string },
): Promise<InventoryReconcileResponse> {
  const { schoolId, userId } = actor;
  const sortedIds = [...new Set(input.copyIds)].sort();

  return transactionWithDeadlockRetry(db, async (tx) => {
    const [session] = await tx
      .select()
      .from(inventorySessions)
      .where(
        and(
          eq(inventorySessions.id, sessionId),
          eq(inventorySessions.schoolId, schoolId),
        ),
      )
      .for("share")
      .limit(1);

    if (!session) {
      throw new AppError(
        404,
        "INVENTORY_SESSION_NOT_FOUND",
        "Sayım oturumu bulunamadı.",
      );
    }
    if (isClosedStatus(session.status)) {
      throw new AppError(
        409,
        "INVENTORY_SESSION_CLOSED",
        "Kapatılmış bir sayım oturumunda düzeltme yapılamaz.",
      );
    }

    const resolvedShelfId = input.targetShelfId ?? session.shelfLocationId;
    if (!resolvedShelfId) {
      throw new AppError(
        422,
        "TARGET_SHELF_REQUIRED",
        "Nüshaların taşınacağı hedef rafı seçmelisiniz.",
      );
    }

    const [targetShelf] = await tx
      .select({
        id: shelfLocations.id,
        code: shelfLocations.code,
        isActive: shelfLocations.isActive,
        unitId: libraryUnits.id,
        unitIsActive: libraryUnits.isActive,
      })
      .from(shelfLocations)
      .innerJoin(
        libraryUnits,
        and(
          eq(libraryUnits.id, shelfLocations.libraryUnitId),
          eq(libraryUnits.schoolId, shelfLocations.schoolId),
        ),
      )
      .where(
        and(
          eq(shelfLocations.id, resolvedShelfId),
          eq(shelfLocations.schoolId, schoolId),
        ),
      )
      .for("share", { of: shelfLocations })
      .limit(1);

    if (!targetShelf) {
      throw new AppError(
        404,
        "SHELF_NOT_FOUND",
        "Hedef raf okulunuzda bulunamadı.",
      );
    }
    if (!targetShelf.isActive) {
      throw new AppError(
        422,
        "SHELF_INACTIVE",
        "Pasif durumdaki bir rafa nüsha taşınamaz.",
      );
    }
    if (!targetShelf.unitIsActive) {
      throw new AppError(
        422,
        "UNIT_INACTIVE",
        "Pasif durumdaki bir birimin rafına nüsha taşınamaz.",
      );
    }

    const lockedCopies = await tx
      .select()
      .from(copies)
      .where(
        and(
          eq(copies.schoolId, schoolId),
          inArray(copies.id, sortedIds),
          isNull(copies.deletedAt),
        ),
      )
      .orderBy(asc(copies.id))
      .for("update");

    const foundMap = new Map(lockedCopies.map((c) => [c.id, c]));
    const updatedIds: string[] = [];
    const skipped: InventoryReconcileSkippedItem[] = [];
    const now = new Date();

    for (const id of sortedIds) {
      const copy = foundMap.get(id);
      if (!copy) {
        skipped.push({
          copyId: id,
          assetNumber: null,
          reason: "Nüsha bulunamadı veya silinmiş.",
        });
        continue;
      }
      if (
        copy.shelfLocationId === targetShelf.id &&
        copy.unitId === targetShelf.unitId
      ) {
        skipped.push({
          copyId: id,
          assetNumber: copy.assetNumber,
          reason: `Nüsha zaten ${targetShelf.code} rafında kayıtlı.`,
        });
        continue;
      }
      await tx
        .update(copies)
        .set({
          shelfLocationId: targetShelf.id,
          unitId: targetShelf.unitId,
          updatedAt: now,
        })
        .where(and(eq(copies.id, id), eq(copies.schoolId, schoolId)));
      updatedIds.push(id);
    }

    if (updatedIds.length > 0) {
      await writeAuditLog(tx, {
        schoolId,
        actorUserId: userId,
        action: "INVENTORY_RECONCILE_MOVE_SHELF",
        entityType: "inventory_session",
        entityId: sessionId,
        metadataJson: {
          targetShelfId: targetShelf.id,
          targetShelfCode: targetShelf.code,
          updatedCount: updatedIds.length,
          copyIds: updatedIds,
        },
      });
    }

    const summary = await computeSessionSummaryInTx(tx, schoolId, session);
    return { updatedIds, skipped, summary };
  });
}

export async function reconcileRestoreFoundCopies(
  db: FarabiDatabase,
  actor: InventoryActor,
  sessionId: string,
  copyIds: string[],
): Promise<InventoryReconcileResponse> {
  const { schoolId, userId } = actor;
  const sortedIds = [...new Set(copyIds)].sort();

  return transactionWithDeadlockRetry(db, async (tx) => {
    const [session] = await tx
      .select()
      .from(inventorySessions)
      .where(
        and(
          eq(inventorySessions.id, sessionId),
          eq(inventorySessions.schoolId, schoolId),
        ),
      )
      .for("share")
      .limit(1);

    if (!session) {
      throw new AppError(
        404,
        "INVENTORY_SESSION_NOT_FOUND",
        "Sayım oturumu bulunamadı.",
      );
    }
    if (isClosedStatus(session.status)) {
      throw new AppError(
        409,
        "INVENTORY_SESSION_CLOSED",
        "Kapatılmış bir sayım oturumunda düzeltme yapılamaz.",
      );
    }

    const scannedRows = await tx
      .selectDistinct({ copyId: inventoryScans.copyId })
      .from(inventoryScans)
      .where(
        and(
          eq(inventoryScans.schoolId, schoolId),
          eq(inventoryScans.sessionId, sessionId),
          isNotNull(inventoryScans.copyId),
          inArray(inventoryScans.copyId, sortedIds),
        ),
      );
    const scannedSet = new Set(scannedRows.map((r) => r.copyId));

    const lockedCopies = await tx
      .select()
      .from(copies)
      .where(
        and(
          eq(copies.schoolId, schoolId),
          inArray(copies.id, sortedIds),
          isNull(copies.deletedAt),
        ),
      )
      .orderBy(asc(copies.id))
      .for("update");

    const foundMap = new Map(lockedCopies.map((c) => [c.id, c]));
    const updatedIds: string[] = [];
    const skipped: InventoryReconcileSkippedItem[] = [];
    const restoredGoodCopies: Array<typeof lockedCopies[number]> = [];
    const now = new Date();

    for (const id of sortedIds) {
      const copy = foundMap.get(id);
      if (!copy) {
        skipped.push({
          copyId: id,
          assetNumber: null,
          reason: "Nüsha bulunamadı veya silinmiş.",
        });
        continue;
      }
      if (!scannedSet.has(id)) {
        skipped.push({
          copyId: id,
          assetNumber: copy.assetNumber,
          reason: "Nüsha bu sayım oturumunda okutulmamış.",
        });
        continue;
      }
      if (copy.loanStatus !== "lost") {
        skipped.push({
          copyId: id,
          assetNumber: copy.assetNumber,
          reason: `Nüsha durumu "${COPY_LOAN_STATUS_LABELS_TR[copy.loanStatus]}" olduğu için geri alınmadı.`,
        });
        continue;
      }

      const [changed] = await tx
        .update(copies)
        .set({ loanStatus: "available", updatedAt: now })
        .where(and(eq(copies.id, id), eq(copies.schoolId, schoolId)))
        .returning();

      if (changed) {
        updatedIds.push(id);
        if (changed.condition === "good") {
          restoredGoodCopies.push(changed);
        }
      }
    }

    if (restoredGoodCopies.length > 0) {
      const materialIds = [
        ...new Set(restoredGoodCopies.map((c) => c.schoolMaterialId)),
      ];
      const lockedMaterials = await lockSchoolMaterialsInTx(
        tx,
        schoolId,
        materialIds,
      );
      await offerAvailableCopiesToQueueInTx(tx, {
        schoolId,
        actorUserId: userId,
        lockedMaterials,
        copies: restoredGoodCopies,
        trigger: "copy_restored",
      });
    }

    if (updatedIds.length > 0) {
      await writeAuditLog(tx, {
        schoolId,
        actorUserId: userId,
        action: "INVENTORY_RECONCILE_RESTORE_FOUND",
        entityType: "inventory_session",
        entityId: sessionId,
        metadataJson: {
          updatedCount: updatedIds.length,
          copyIds: updatedIds,
        },
      });
    }

    const summary = await computeSessionSummaryInTx(tx, schoolId, session);
    return { updatedIds, skipped, summary };
  });
}

export { zeroSummary };
