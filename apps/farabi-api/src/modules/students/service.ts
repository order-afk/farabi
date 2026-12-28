import { randomBytes } from "node:crypto";
import fontkit from "@pdf-lib/fontkit";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import { PDFDocument, rgb, type PDFImage } from "pdf-lib";
import {
  STUDENT_CARDS_PDF_MAX_CARDS,
  STUDENT_CARD_PREFIX,
  buildStudentCardBarcodeBase,
  encodeCode128,
  formatGradeSection,
  joinFullName,
  maskCardToken,
  parseBarcode,
  parseGradeSection,
  splitFullName,
  type BulkDeactivateStudentsRequest,
  type BulkDeactivateStudentsResponse,
  type CreateStudentInput,
  type IssueStudentCardsPdfParsed,
  type IssuedCardResponse,
  type LibraryCardSummaryDto,
  type MyLibraryCardResponse,
  type PaginatedStudentsResponse,
  type RevokeCardInput,
  type RevokeCardResponse,
  type StudentActiveLoanSummaryDto,
  type StudentCardsPdfRequest,
  type StudentDetailDto,
  type StudentPasswordResetResponse,
  type StudentProfileResponse,
  type StudentsListQuery,
  type UpdateStudentInput,
  type UserRole,
} from "@farabi/shared";
import {
  catalogRecords,
  copies,
  libraryCards,
  loans,
  memberships,
  refreshTokens,
  schoolMaterials,
  schools,
  students,
  users,
  type FarabiDatabase,
} from "../../db/index";
import { transactionWithDeadlockRetry } from "../../db/transaction";
import { AppError } from "../../errors";
import {
  generateStudentCardCode,
  generateTemporaryPassword,
  hashPassword,
  hashStudentCardCode,
} from "../auth/crypto";
import { revokeSessionsInTx, setLoginActiveInTx } from "../auth/login-access";
import { cancelStudentReservationsInTx } from "../circulation/service";
import {
  escapeIlikePattern,
  isPgUniqueViolation,
  studentMatches,
  writeAuditLog,
  type DbOrTx,
} from "../inventory-helpers";
import {
  A4_HEIGHT_PT,
  A4_WIDTH_PT,
  MM_TO_PT,
  formatIsoDate,
  loadBundledFonts,
  renderCode128Png,
  truncateText,
} from "../labels/pdf-helpers";

export interface AuthContext {
  schoolId: string;
  userId: string;
}

interface CardRow {
  id: string;
  studentId: string;
  cardToken: string;
  status: "active" | "revoked";
  issuedAt: Date;
  revokedAt: Date | null;
}

function mapCardSummary(row: CardRow): LibraryCardSummaryDto {
  return {
    id: row.id,
    status: row.status,
    issuedAt: row.issuedAt.toISOString(),
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    maskedToken: maskCardToken(row.cardToken),
  };
}

export function generateStudentCardToken(): string {
  const token = `${STUDENT_CARD_PREFIX}${randomBytes(24).toString("base64url")}`;
  const parsed = parseBarcode(token);
  if (parsed.kind !== "STUDENT_CARD") {
    throw new AppError(
      500,
      "CARD_TOKEN_GENERATION_FAILED",
      "Öğrenci kartı kodu üretilirken beklenmeyen bir hata oluştu.",
    );
  }
  return parsed.normalized;
}

async function getActiveLoanCountsByStudentIds(
  db: DbOrTx,
  schoolId: string,
  studentIds: readonly string[],
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (studentIds.length === 0) {
    return map;
  }

  const rows = await db
    .select({
      studentId: loans.studentId,
      activeCount: sql<number>`count(*)::int`,
    })
    .from(loans)
    .where(
      and(
        eq(loans.schoolId, schoolId),
        inArray(loans.studentId, [...studentIds]),
        isNull(loans.returnedAt),
      ),
    )
    .groupBy(loans.studentId);

  for (const row of rows) {
    if (row.studentId) {
      map.set(row.studentId, Number(row.activeCount ?? 0));
    }
  }
  return map;
}

async function getActiveCardsByStudentIds(
  db: DbOrTx,
  schoolId: string,
  studentIds: readonly string[],
): Promise<Map<string, LibraryCardSummaryDto>> {
  const map = new Map<string, LibraryCardSummaryDto>();
  if (studentIds.length === 0) {
    return map;
  }

  const rows = await db
    .select({
      id: libraryCards.id,
      studentId: libraryCards.studentId,
      cardToken: libraryCards.cardToken,
      status: libraryCards.status,
      issuedAt: libraryCards.issuedAt,
      revokedAt: libraryCards.revokedAt,
    })
    .from(libraryCards)
    .where(
      and(
        eq(libraryCards.schoolId, schoolId),
        inArray(libraryCards.studentId, [...studentIds]),
        eq(libraryCards.status, "active"),
      ),
    );

  for (const row of rows) {
    map.set(row.studentId, mapCardSummary(row));
  }
  return map;
}

export async function listStudents(
  db: FarabiDatabase,
  schoolId: string,
  query: StudentsListQuery,
): Promise<PaginatedStudentsResponse> {
  const conditions: SQL[] = [eq(students.schoolId, schoolId)];

  if (query.isActive === "true") {
    conditions.push(eq(students.isActive, true));
  } else if (query.isActive === "false") {
    conditions.push(eq(students.isActive, false));
  }

  if (query.grade) {
    conditions.push(eq(students.grade, query.grade));
  }

  if (query.section) {
    conditions.push(eq(students.section, query.section));
  }

  if (query.q) {
    const searchClause = studentMatches(`%${escapeIlikePattern(query.q)}%`);
    if (searchClause) {
      conditions.push(searchClause);
    }
  }

  const whereClause = and(...conditions);

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(students)
    .where(whereClause);

  const total = Number(countRow?.total ?? 0);
  const offset = (query.page - 1) * query.limit;

  const rows = await db
    .select({
      id: students.id,
      schoolNumber: students.schoolNumber,
      firstName: students.firstName,
      lastName: students.lastName,
      grade: students.grade,
      section: students.section,
      isActive: students.isActive,
      hasCardCode: sql<boolean>`${students.cardCodeHash} IS NOT NULL`,
      cardCodeIssuedAt: students.cardCodeIssuedAt,
      cardBarcode: students.cardBarcode,
    })
    .from(students)
    .where(whereClause)
    .orderBy(
      asc(students.grade),
      asc(students.section),
      asc(students.schoolNumber),
      asc(students.id),
    )
    .limit(query.limit)
    .offset(offset);

  const studentIds = rows.map((r) => r.id);
  const [loanCounts, activeCards, classRows] = await Promise.all([
    getActiveLoanCountsByStudentIds(db, schoolId, studentIds),
    getActiveCardsByStudentIds(db, schoolId, studentIds),
    db
      .selectDistinct({
        grade: students.grade,
        section: students.section,
      })
      .from(students)
      .where(and(eq(students.schoolId, schoolId), eq(students.isActive, true))),
  ]);

  const gradeSections = classRows
    .map((r) => formatGradeSection(r.grade, r.section))
    .sort((a, b) => a.localeCompare(b, "tr-TR", { numeric: true }));

  const items: StudentDetailDto[] = rows.map((r) => ({
    id: r.id,
    schoolNumber: r.schoolNumber,
    fullName: joinFullName(r.firstName, r.lastName),
    grade: r.grade,
    section: r.section,
    isActive: r.isActive,
    activeLoanCount: loanCounts.get(r.id) ?? 0,
    activeCard: activeCards.get(r.id) ?? null,
    hasCardCode: Boolean(r.hasCardCode),
    cardCodeIssuedAt: r.cardCodeIssuedAt
      ? r.cardCodeIssuedAt.toISOString()
      : null,
    cardBarcode: r.cardBarcode ?? null,
  }));

  return {
    items,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
    },
    gradeSections,
  };
}

export async function createStudent(
  db: FarabiDatabase,
  auth: AuthContext,
  input: CreateStudentInput,
): Promise<StudentDetailDto> {
  const { firstName, lastName } = splitFullName(input.fullName);

  try {
    return await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(students)
        .values({
          schoolId: auth.schoolId,
          schoolNumber: input.schoolNumber,
          firstName,
          lastName,
          grade: input.grade,
          section: input.section,
          isActive: true,
        })
        .returning({
          id: students.id,
          schoolNumber: students.schoolNumber,
          firstName: students.firstName,
          lastName: students.lastName,
          grade: students.grade,
          section: students.section,
          isActive: students.isActive,
        });

      if (!inserted) {
        throw new AppError(
          500,
          "STUDENT_CREATE_FAILED",
          "Öğrenci kaydı oluşturulamadı.",
        );
      }

      // KVKK: log entity ID only — no student name, school number, or class metadata.
      await writeAuditLog(tx, {
        schoolId: auth.schoolId,
        actorUserId: auth.userId,
        action: "STUDENT_CREATED",
        entityType: "student",
        entityId: inserted.id,
        metadataJson: { studentId: inserted.id },
      });

      return {
        id: inserted.id,
        schoolNumber: inserted.schoolNumber,
        fullName: joinFullName(inserted.firstName, inserted.lastName),
        grade: inserted.grade,
        section: inserted.section,
        isActive: inserted.isActive,
        activeLoanCount: 0,
        activeCard: null,
        hasCardCode: false,
        cardCodeIssuedAt: null,
        cardBarcode: null,
      };
    });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      throw new AppError(
        409,
        "STUDENT_NUMBER_EXISTS",
        "Bu okul numarası okulunuzda başka bir öğrenci için zaten kayıtlı.",
      );
    }
    throw err;
  }
}

export async function getStudentProfile(
  db: FarabiDatabase,
  schoolId: string,
  studentId: string,
): Promise<StudentProfileResponse> {
  const [student] = await db
    .select({
      id: students.id,
      schoolNumber: students.schoolNumber,
      firstName: students.firstName,
      lastName: students.lastName,
      grade: students.grade,
      section: students.section,
      isActive: students.isActive,
      hasCardCode: sql<boolean>`${students.cardCodeHash} IS NOT NULL`,
      cardCodeIssuedAt: students.cardCodeIssuedAt,
      cardBarcode: students.cardBarcode,
      createdAt: students.createdAt,
      updatedAt: students.updatedAt,
    })
    .from(students)
    .where(and(eq(students.id, studentId), eq(students.schoolId, schoolId)))
    .limit(1);

  if (!student) {
    throw new AppError(
      404,
      "STUDENT_NOT_FOUND",
      "Öğrenci kaydı bulunamadı.",
    );
  }

  const [cardRows, activeLoanRows] = await Promise.all([
    db
      .select({
        id: libraryCards.id,
        studentId: libraryCards.studentId,
        cardToken: libraryCards.cardToken,
        status: libraryCards.status,
        issuedAt: libraryCards.issuedAt,
        revokedAt: libraryCards.revokedAt,
      })
      .from(libraryCards)
      .where(
        and(
          eq(libraryCards.schoolId, schoolId),
          eq(libraryCards.studentId, studentId),
        ),
      )
      .orderBy(desc(libraryCards.issuedAt)),
    db
      .select({
        id: loans.id,
        copyId: loans.copyId,
        assetNumber: copies.assetNumber,
        title: catalogRecords.title,
        loanedAt: loans.loanedAt,
        dueAt: loans.dueAt,
        renewalCount: loans.renewalCount,
      })
      .from(loans)
      .innerJoin(
        copies,
        and(eq(copies.id, loans.copyId), eq(copies.schoolId, loans.schoolId)),
      )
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
      .where(
        and(
          eq(loans.schoolId, schoolId),
          eq(loans.studentId, studentId),
          isNull(loans.returnedAt),
        ),
      )
      .orderBy(asc(loans.dueAt)),
  ]);

  const cards = cardRows.map(mapCardSummary);
  const activeCard = cards.find((c) => c.status === "active") ?? null;

  const activeLoans: StudentActiveLoanSummaryDto[] = activeLoanRows.map(
    (row) => ({
      id: row.id,
      copyId: row.copyId,
      assetNumber: row.assetNumber,
      title: row.title,
      loanedAt: row.loanedAt.toISOString(),
      dueAt: row.dueAt.toISOString(),
      renewalCount: row.renewalCount,
    }),
  );

  return {
    id: student.id,
    schoolNumber: student.schoolNumber,
    fullName: joinFullName(student.firstName, student.lastName),
    grade: student.grade,
    section: student.section,
    isActive: student.isActive,
    activeLoanCount: activeLoans.length,
    activeCard,
    hasCardCode: Boolean(student.hasCardCode),
    cardCodeIssuedAt: student.cardCodeIssuedAt
      ? student.cardCodeIssuedAt.toISOString()
      : null,
    cardBarcode: student.cardBarcode ?? null,
    cards,
    activeLoans,
    createdAt: student.createdAt.toISOString(),
    updatedAt: student.updatedAt.toISOString(),
  };
}

/** Roles whose login follows the student record; staff accounts are never switched from here. */
const STUDENT_LOGIN_ROLES: readonly UserRole[] = ["student", "student_assistant"];

/** Opens or closes the login linked to a student at this school. */
async function setStudentLoginActive(
  tx: DbOrTx,
  params: { schoolId: string; userId: string; isActive: boolean; now: Date },
): Promise<void> {
  const [membership] = await tx
    .select({ role: memberships.role })
    .from(memberships)
    .where(
      and(
        eq(memberships.schoolId, params.schoolId),
        eq(memberships.userId, params.userId),
      ),
    )
    .for("update")
    .limit(1);

  if (membership && !STUDENT_LOGIN_ROLES.includes(membership.role)) {
    if (params.isActive) {
      return;
    }
    throw new AppError(
      409,
      "STUDENT_LINKED_TO_STAFF",
      "Bu öğrenci kaydı bir personel hesabına bağlı olduğu için pasife alınamaz. Önce hesabın rolünü düzeltin.",
    );
  }

  await setLoginActiveInTx(tx, params);
}

export async function updateStudent(
  db: FarabiDatabase,
  auth: AuthContext,
  studentId: string,
  input: UpdateStudentInput,
): Promise<StudentDetailDto> {
  try {
    return await transactionWithDeadlockRetry(db, async (tx) => {
      const [existing] = await tx
        .select({
          id: students.id,
          userId: students.userId,
          schoolNumber: students.schoolNumber,
          firstName: students.firstName,
          lastName: students.lastName,
          grade: students.grade,
          section: students.section,
          isActive: students.isActive,
        })
        .from(students)
        .where(
          and(
            eq(students.id, studentId),
            eq(students.schoolId, auth.schoolId),
          ),
        )
        .for("update")
        .limit(1);

      if (!existing) {
        throw new AppError(
          404,
          "STUDENT_NOT_FOUND",
          "Öğrenci kaydı bulunamadı.",
        );
      }

      const [loanCountRow] = await tx
        .select({ activeCount: sql<number>`count(*)::int` })
        .from(loans)
        .where(
          and(
            eq(loans.schoolId, auth.schoolId),
            eq(loans.studentId, studentId),
            isNull(loans.returnedAt),
          ),
        );

      const activeLoanCount = Number(loanCountRow?.activeCount ?? 0);

      if (input.isActive === false && activeLoanCount > 0) {
        throw new AppError(
          409,
          "STUDENT_HAS_ACTIVE_LOANS",
          "Aktif ödünç kitabı bulunan öğrenci pasife alınamaz. Önce iade işlemlerini tamamlayın.",
        );
      }

      const updateValues: {
        schoolNumber?: string;
        firstName?: string;
        lastName?: string;
        grade?: string;
        section?: string;
        isActive?: boolean;
        cardCodeHash?: null;
        cardCodeIssuedAt?: null;
        updatedAt: Date;
      } = { updatedAt: new Date() };

      const changedFields: string[] = [];

      if (input.schoolNumber !== undefined) {
        updateValues.schoolNumber = input.schoolNumber;
        changedFields.push("schoolNumber");
      }
      if (input.fullName !== undefined) {
        const split = splitFullName(input.fullName);
        updateValues.firstName = split.firstName;
        updateValues.lastName = split.lastName;
        changedFields.push("fullName");
      }
      if (input.grade !== undefined) {
        updateValues.grade = input.grade;
        changedFields.push("grade");
      }
      if (input.section !== undefined) {
        updateValues.section = input.section;
        changedFields.push("section");
      }
      if (input.isActive !== undefined) {
        updateValues.isActive = input.isActive;
        changedFields.push("isActive");
        if (input.isActive === false) {
          updateValues.cardCodeHash = null;
          updateValues.cardCodeIssuedAt = null;
        }
      }

      const [updated] = await tx
        .update(students)
        .set(updateValues)
        .where(
          and(
            eq(students.id, studentId),
            eq(students.schoolId, auth.schoolId),
          ),
        )
        .returning({
          id: students.id,
          schoolNumber: students.schoolNumber,
          firstName: students.firstName,
          lastName: students.lastName,
          grade: students.grade,
          section: students.section,
          isActive: students.isActive,
          hasCardCode: sql<boolean>`${students.cardCodeHash} IS NOT NULL`,
          cardCodeIssuedAt: students.cardCodeIssuedAt,
          cardBarcode: students.cardBarcode,
        });

      if (!updated) {
        throw new AppError(
          404,
          "STUDENT_NOT_FOUND",
          "Öğrenci kaydı bulunamadı.",
        );
      }

      const isReactivated = input.isActive === true && !existing.isActive;
      if (existing.userId && (input.isActive === false || isReactivated)) {
        await setStudentLoginActive(tx, {
          schoolId: auth.schoolId,
          userId: existing.userId,
          isActive: updated.isActive,
          now: updateValues.updatedAt,
        });
      }

      let revokedCardsCount = 0;
      let cancelledReservationsCount = 0;
      if (input.isActive === false) {
        const revokedRows = await tx
          .update(libraryCards)
          .set({
            status: "revoked",
            revokedAt: updateValues.updatedAt,
            revokedBy: auth.userId,
          })
          .where(
            and(
              eq(libraryCards.schoolId, auth.schoolId),
              eq(libraryCards.studentId, updated.id),
              eq(libraryCards.status, "active"),
            ),
          )
          .returning({ id: libraryCards.id });
        revokedCardsCount = revokedRows.length;

        cancelledReservationsCount = await cancelStudentReservationsInTx(tx, {
          schoolId: auth.schoolId,
          actorUserId: auth.userId,
          studentId: updated.id,
        });
      }

      await writeAuditLog(tx, {
        schoolId: auth.schoolId,
        actorUserId: auth.userId,
        action: "STUDENT_UPDATED",
        entityType: "student",
        entityId: updated.id,
        metadataJson: {
          studentId: updated.id,
          changedFields,
          ...(input.isActive === false
            ? { revokedCardsCount, cancelledReservationsCount }
            : {}),
        },
      });

      const activeCards = await getActiveCardsByStudentIds(tx, auth.schoolId, [
        updated.id,
      ]);

      return {
        id: updated.id,
        schoolNumber: updated.schoolNumber,
        fullName: joinFullName(updated.firstName, updated.lastName),
        grade: updated.grade,
        section: updated.section,
        isActive: updated.isActive,
        activeLoanCount,
        activeCard: activeCards.get(updated.id) ?? null,
        hasCardCode: Boolean(updated.hasCardCode),
        cardCodeIssuedAt: updated.cardCodeIssuedAt
          ? updated.cardCodeIssuedAt.toISOString()
          : null,
        cardBarcode: updated.cardBarcode ?? null,
      };
    });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      throw new AppError(
        409,
        "STUDENT_NUMBER_EXISTS",
        "Bu okul numarası okulunuzda başka bir öğrenci için zaten kayıtlı.",
      );
    }
    throw err;
  }
}

export async function issueStudentCard(
  db: FarabiDatabase,
  auth: AuthContext,
  studentId: string,
): Promise<IssuedCardResponse> {
  return db.transaction(async (tx) => {
    const [student] = await tx
      .select({
        id: students.id,
        isActive: students.isActive,
      })
      .from(students)
      .where(
        and(eq(students.id, studentId), eq(students.schoolId, auth.schoolId)),
      )
      .for("update")
      .limit(1);

    if (!student) {
      throw new AppError(
        404,
        "STUDENT_NOT_FOUND",
        "Öğrenci kaydı bulunamadı.",
      );
    }

    if (!student.isActive) {
      throw new AppError(
        409,
        "STUDENT_INACTIVE",
        "Pasif durumdaki öğrenciye yeni kütüphane kartı üretilemez.",
      );
    }

    const now = new Date();

    const revokedRows = await tx
      .update(libraryCards)
      .set({
        status: "revoked",
        revokedAt: now,
        revokedBy: auth.userId,
      })
      .where(
        and(
          eq(libraryCards.schoolId, auth.schoolId),
          eq(libraryCards.studentId, student.id),
          eq(libraryCards.status, "active"),
        ),
      )
      .returning({ id: libraryCards.id });

    const rawCardToken = generateStudentCardToken();

    const [inserted] = await tx
      .insert(libraryCards)
      .values({
        schoolId: auth.schoolId,
        studentId: student.id,
        cardToken: rawCardToken,
        status: "active",
        issuedAt: now,
      })
      .returning({
        id: libraryCards.id,
        studentId: libraryCards.studentId,
        cardToken: libraryCards.cardToken,
        status: libraryCards.status,
        issuedAt: libraryCards.issuedAt,
        revokedAt: libraryCards.revokedAt,
      });

    if (!inserted) {
      throw new AppError(
        500,
        "CARD_ISSUE_FAILED",
        "Öğrenci kütüphane kartı oluşturulamadı.",
      );
    }

    // KVKK: never write raw cardToken into audit_logs.
    await writeAuditLog(tx, {
      schoolId: auth.schoolId,
      actorUserId: auth.userId,
      action: "LIBRARY_CARD_ISSUED",
      entityType: "library_card",
      entityId: inserted.id,
      metadataJson: {
        studentId: student.id,
        cardId: inserted.id,
        rotatedCount: revokedRows.length,
      },
    });

    return {
      card: mapCardSummary(inserted),
      cardToken: rawCardToken,
    };
  });
}

export async function revokeStudentCard(
  db: FarabiDatabase,
  auth: AuthContext,
  studentId: string,
  cardId: string,
  input: RevokeCardInput,
): Promise<RevokeCardResponse> {
  return db.transaction(async (tx) => {
    const [student] = await tx
      .select({ id: students.id })
      .from(students)
      .where(
        and(eq(students.id, studentId), eq(students.schoolId, auth.schoolId)),
      )
      .for("update")
      .limit(1);

    if (!student) {
      throw new AppError(
        404,
        "STUDENT_NOT_FOUND",
        "Öğrenci kaydı bulunamadı.",
      );
    }

    const [card] = await tx
      .select({
        id: libraryCards.id,
        studentId: libraryCards.studentId,
        cardToken: libraryCards.cardToken,
        status: libraryCards.status,
        issuedAt: libraryCards.issuedAt,
        revokedAt: libraryCards.revokedAt,
      })
      .from(libraryCards)
      .where(
        and(
          eq(libraryCards.id, cardId),
          eq(libraryCards.schoolId, auth.schoolId),
          eq(libraryCards.studentId, studentId),
        ),
      )
      .for("update")
      .limit(1);

    if (!card) {
      throw new AppError(
        404,
        "CARD_NOT_FOUND",
        "Belirtilen öğrenci kütüphane kartı bulunamadı.",
      );
    }

    if (card.status === "revoked") {
      throw new AppError(
        409,
        "CARD_ALREADY_REVOKED",
        "Bu kütüphane kartı zaten iptal edilmiş.",
      );
    }

    const now = new Date();
    const [updated] = await tx
      .update(libraryCards)
      .set({
        status: "revoked",
        revokedAt: now,
        revokedBy: auth.userId,
      })
      .where(
        and(eq(libraryCards.id, cardId), eq(libraryCards.schoolId, auth.schoolId)),
      )
      .returning({
        id: libraryCards.id,
        studentId: libraryCards.studentId,
        cardToken: libraryCards.cardToken,
        status: libraryCards.status,
        issuedAt: libraryCards.issuedAt,
        revokedAt: libraryCards.revokedAt,
      });

    if (!updated) {
      throw new AppError(
        404,
        "CARD_NOT_FOUND",
        "Belirtilen öğrenci kütüphane kartı bulunamadı.",
      );
    }

    // KVKK: never write raw cardToken or free-text reason (may contain PII) into audit_logs.
    await writeAuditLog(tx, {
      schoolId: auth.schoolId,
      actorUserId: auth.userId,
      action: "LIBRARY_CARD_REVOKED",
      entityType: "library_card",
      entityId: updated.id,
      metadataJson: {
        studentId: student.id,
        cardId: updated.id,
        hasReason: Boolean(input.reason),
      },
    });

    return {
      card: mapCardSummary(updated),
    };
  });
}

export async function getMyLibraryCard(
  db: FarabiDatabase,
  auth: AuthContext,
): Promise<MyLibraryCardResponse> {
  const [school] = await db
    .select({ code: schools.code, name: schools.name })
    .from(schools)
    .where(eq(schools.id, auth.schoolId))
    .limit(1);

  if (!school) {
    throw new AppError(404, "SCHOOL_NOT_FOUND", "Okul kaydı bulunamadı.");
  }

  const [student] = await db
    .select({
      id: students.id,
      schoolNumber: students.schoolNumber,
      firstName: students.firstName,
      lastName: students.lastName,
      grade: students.grade,
      section: students.section,
      isActive: students.isActive,
    })
    .from(students)
    .where(
      and(
        eq(students.schoolId, auth.schoolId),
        eq(students.userId, auth.userId),
      ),
    )
    .limit(1);

  if (!student) {
    return {
      status: "missing",
      student: null,
      message:
        "Hesabınıza bağlı bir öğrenci kaydı bulunamadı. Lütfen kütüphane sorumlusu ile iletişime geçin.",
    };
  }

  const studentInfo = {
    schoolName: school.name,
    schoolCode: school.code,
    fullName: joinFullName(student.firstName, student.lastName),
    schoolNumber: student.schoolNumber,
    grade: student.grade,
    section: student.section,
  };

  if (!student.isActive) {
    return {
      status: "revoked",
      student: studentInfo,
      revokedAt: null,
      message:
        "Öğrenci kaydınız pasif durumda olduğu için dijital kütüphane kartınız kullanıma kapalıdır.",
    };
  }

  const cardRows = await db
    .select({
      id: libraryCards.id,
      cardToken: libraryCards.cardToken,
      status: libraryCards.status,
      issuedAt: libraryCards.issuedAt,
      revokedAt: libraryCards.revokedAt,
    })
    .from(libraryCards)
    .where(
      and(
        eq(libraryCards.schoolId, auth.schoolId),
        eq(libraryCards.studentId, student.id),
      ),
    )
    .orderBy(desc(libraryCards.issuedAt));

  const activeCard = cardRows.find((c) => c.status === "active");
  if (activeCard) {
    return {
      status: "active",
      student: studentInfo,
      cardId: activeCard.id,
      issuedAt: activeCard.issuedAt.toISOString(),
      maskedToken: maskCardToken(activeCard.cardToken),
      cardToken: activeCard.cardToken,
    };
  }

  const latestRevoked = cardRows.find((c) => c.status === "revoked");
  if (latestRevoked) {
    return {
      status: "revoked",
      student: studentInfo,
      revokedAt: latestRevoked.revokedAt
        ? latestRevoked.revokedAt.toISOString()
        : null,
      message:
        "Kütüphane kartınız iptal edilmiştir. Yeni kart çıkarmak için kütüphane masasına başvurabilirsiniz.",
    };
  }

  return {
    status: "missing",
    student: studentInfo,
    message:
      "Henüz tanımlı bir kütüphane kartınız bulunmuyor. Kart oluşturmak için kütüphane masasına başvurabilirsiniz.",
  };
}

export async function generateStudentCardsPdf(
  db: FarabiDatabase,
  auth: AuthContext,
  input: StudentCardsPdfRequest,
): Promise<{
  buffer: Buffer;
  filename: string;
  cardCount: number;
  pageCount: number;
}> {
  const { schoolRow, rows } = await db.transaction(async (tx) => {
    const [school] = await tx
      .select({ code: schools.code, name: schools.name })
      .from(schools)
      .where(eq(schools.id, auth.schoolId))
      .limit(1);

    if (!school) {
      throw new AppError(404, "SCHOOL_NOT_FOUND", "Okul kaydı bulunamadı.");
    }

    const conditions: SQL[] = [
      eq(students.schoolId, auth.schoolId),
      eq(students.isActive, true),
      eq(libraryCards.status, "active"),
    ];

    const hasGradeSectionFilter = Boolean(input.gradeSection);
    if (input.studentIds && input.studentIds.length > 0) {
      conditions.push(inArray(students.id, input.studentIds));
    }
    if (input.gradeSection) {
      const parsedClass = parseGradeSection(input.gradeSection);
      if (!parsedClass) {
        throw new AppError(
          400,
          "INVALID_GRADE_SECTION",
          "Sınıf / Şube filtresi '9/A' biçiminde olmalıdır.",
        );
      }
      conditions.push(eq(students.grade, parsedClass.grade));
      conditions.push(eq(students.section, parsedClass.section));
    } else {
      if (input.grade) {
        conditions.push(eq(students.grade, input.grade));
      }
      if (input.section) {
        conditions.push(eq(students.section, input.section));
      }
    }

    const data = await tx
      .select({
        cardId: libraryCards.id,
        cardToken: libraryCards.cardToken,
        schoolNumber: students.schoolNumber,
        firstName: students.firstName,
        lastName: students.lastName,
        grade: students.grade,
        section: students.section,
      })
      .from(libraryCards)
      .innerJoin(
        students,
        and(
          eq(students.id, libraryCards.studentId),
          eq(students.schoolId, libraryCards.schoolId),
        ),
      )
      .where(and(...conditions))
      .orderBy(
        asc(students.grade),
        asc(students.section),
        asc(students.schoolNumber),
      )
      .limit(STUDENT_CARDS_PDF_MAX_CARDS);

    if (data.length === 0) {
      throw new AppError(
        hasGradeSectionFilter ? 400 : 404,
        "NO_ACTIVE_CARDS_FOUND",
        hasGradeSectionFilter
          ? `${input.gradeSection} sınıf/şubesinde yazdırılacak aktif kütüphane kartı bulunamadı.`
          : "Yazdırılacak aktif öğrenci kütüphane kartı bulunamadı.",
      );
    }

    // KVKK: record count only, never student IDs, names, or card tokens.
    await writeAuditLog(tx, {
      schoolId: auth.schoolId,
      actorUserId: auth.userId,
      action: "STUDENT_CARDS_PDF_GENERATED",
      entityType: "school",
      entityId: auth.schoolId,
      metadataJson: {
        cardCount: data.length,
        hasStudentIdFilter: Boolean(input.studentIds?.length),
        hasGradeSectionFilter,
      },
    });

    return { schoolRow: school, rows: data };
  });

  const { regular: regularBytes, bold: boldBytes } = await loadBundledFonts();
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  pdfDoc.setTitle("FARABİ Öğrenci Kütüphane Kartları");
  pdfDoc.setCreator("FARABİ");

  const fontRegular = await pdfDoc.embedFont(regularBytes, { subset: true });
  const fontBold = await pdfDoc.embedFont(boldBytes, { subset: true });

  // A4 2x4 grid, ISO/IEC 7810 ID-1 credit-card proportions (85 x 54 mm)
  const cols = 2;
  const rowsPerPage = 4;
  const perPage = cols * rowsPerPage;
  const cardWidthPt = 85 * MM_TO_PT;
  const cardHeightPt = 54 * MM_TO_PT;
  const colGapPt = 10 * MM_TO_PT;
  const rowGapPt = 10 * MM_TO_PT;
  const marginLeftPt = (A4_WIDTH_PT - (cols * cardWidthPt + (cols - 1) * colGapPt)) / 2;
  const marginTopPt =
    (A4_HEIGHT_PT - (rowsPerPage * cardHeightPt + (rowsPerPage - 1) * rowGapPt)) / 2;

  const pageCount = Math.ceil(rows.length / perPage);

  const borderColor = rgb(0.65, 0.7, 0.76);
  const headerBg = rgb(0.11, 0.31, 0.65);
  const headerTextColor = rgb(1, 1, 1);
  const textPrimary = rgb(0.08, 0.1, 0.13);
  const textMuted = rgb(0.32, 0.36, 0.42);
  const dividerColor = rgb(0.86, 0.88, 0.91);

  const schoolHeaderText = truncateText(schoolRow.name, 38);
  let currentPage = pdfDoc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);

  for (let idx = 0; idx < rows.length; idx += 1) {
    const pageIndex = Math.floor(idx / perPage);
    if (pageIndex > 0 && idx % perPage === 0) {
      currentPage = pdfDoc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
    }

    const slot = idx % perPage;
    const col = slot % cols;
    const row = Math.floor(slot / cols);

    const x = marginLeftPt + col * (cardWidthPt + colGapPt);
    const yTop = A4_HEIGHT_PT - marginTopPt - row * (cardHeightPt + rowGapPt);
    const y = yTop - cardHeightPt;

    // Outer card cut guide
    currentPage.drawRectangle({
      x,
      y,
      width: cardWidthPt,
      height: cardHeightPt,
      color: rgb(1, 1, 1),
      borderColor,
      borderWidth: 0.75,
      borderDashArray: [3, 2],
    });

    // Header band
    const headerHeightPt = 28;
    currentPage.drawRectangle({
      x: x + 0.5,
      y: yTop - headerHeightPt,
      width: cardWidthPt - 1,
      height: headerHeightPt - 0.5,
      color: headerBg,
    });

    currentPage.drawText("FARABİ • ÖĞRENCİ KÜTÜPHANE KARTI", {
      x: x + 10,
      y: yTop - 11.5,
      size: 6.2,
      font: fontBold,
      color: rgb(0.86, 0.92, 1),
    });

    currentPage.drawText(schoolHeaderText, {
      x: x + 10,
      y: yTop - 22.5,
      size: 8.5,
      font: fontBold,
      color: headerTextColor,
    });

    const item = rows[idx]!;
    const fullName = truncateText(
      joinFullName(item.firstName, item.lastName),
      30,
    );

    // Student name
    currentPage.drawText(fullName, {
      x: x + 10,
      y: yTop - headerHeightPt - 18,
      size: 11.5,
      font: fontBold,
      color: textPrimary,
    });

    // School number & class row (dynamically measured to prevent overlap)
    const rowFontSize = 7.5;
    const minRowGapPt = 6;
    const availableRowWidth = cardWidthPt - 20;
    const maxClassWidth = (availableRowWidth - minRowGapPt) * 0.5;
    const fitToWidth = (
      prefix: string,
      value: string,
      maxWidth: number,
    ): string => {
      const full = `${prefix}${value}`;
      if (fontRegular.widthOfTextAtSize(full, rowFontSize) <= maxWidth) {
        return full;
      }
      let trimmed = value.trim();
      while (trimmed.length > 0) {
        trimmed = trimmed.slice(0, -1);
        const candidate = `${prefix}${trimmed}…`;
        if (fontRegular.widthOfTextAtSize(candidate, rowFontSize) <= maxWidth) {
          return candidate;
        }
      }
      return `${prefix}…`;
    };

    const classText = fitToWidth(
      "Sınıf / Şube: ",
      `${item.grade}-${item.section}`,
      maxClassWidth,
    );
    const classTextWidth = fontRegular.widthOfTextAtSize(
      classText,
      rowFontSize,
    );
    const maxSchoolNoWidth = Math.max(
      0,
      availableRowWidth - minRowGapPt - classTextWidth,
    );
    const schoolNoText = fitToWidth(
      "Okul No: ",
      item.schoolNumber,
      maxSchoolNoWidth,
    );

    currentPage.drawText(schoolNoText, {
      x: x + 10,
      y: yTop - headerHeightPt - 33,
      size: rowFontSize,
      font: fontRegular,
      color: textMuted,
    });

    currentPage.drawText(classText, {
      x: x + cardWidthPt - 10 - classTextWidth,
      y: yTop - headerHeightPt - 33,
      size: rowFontSize,
      font: fontRegular,
      color: textMuted,
    });

    // Subtle divider above barcode zone
    const dividerY = yTop - headerHeightPt - 41;
    currentPage.drawLine({
      start: { x: x + 10, y: dividerY },
      end: { x: x + cardWidthPt - 10, y: dividerY },
      thickness: 0.5,
      color: dividerColor,
    });

    // Code 128 barcode for revocable cardToken
    const barcodePng = await renderCode128Png(item.cardToken, {
      scale: 2,
      height: 11,
    });
    const barcodeImage = await pdfDoc.embedPng(barcodePng);
    const maxBarcodeWidth = cardWidthPt - 20;
    const maxBarcodeHeight = 46;
    const aspectRatio = barcodeImage.width / barcodeImage.height;
    let drawWidth = maxBarcodeWidth;
    let drawHeight = drawWidth / aspectRatio;
    if (drawHeight > maxBarcodeHeight) {
      drawHeight = maxBarcodeHeight;
      drawWidth = drawHeight * aspectRatio;
    }

    const barcodeX = x + (cardWidthPt - drawWidth) / 2;
    const barcodeY = y + 20;

    currentPage.drawImage(barcodeImage, {
      x: barcodeX,
      y: barcodeY,
      width: drawWidth,
      height: drawHeight,
    });

    // Masked token caption & school code footer
    const caption = `Kart: ${maskCardToken(item.cardToken)}`;
    const captionWidth = fontRegular.widthOfTextAtSize(caption, 6.5);
    currentPage.drawText(caption, {
      x: x + (cardWidthPt - captionWidth) / 2,
      y: y + 8,
      size: 6.5,
      font: fontRegular,
      color: textMuted,
    });
  }

  const pdfBytes = await pdfDoc.save();
  const filename = `farabi-ogrenci-kartlari-${formatIsoDate(new Date())}.pdf`;

  return {
    buffer: Buffer.from(pdfBytes),
    filename,
    cardCount: rows.length,
    pageCount,
  };
}

/**
 * Normalizes a school code or school number into a safe lowercase username segment
 * using strictly linear O(n) character scanning (zero backtracking regexes).
 */
function normalizeUsernameSegment(raw: string): string {
  const lower = raw.trim().toLocaleLowerCase("en-US");
  let out = "";
  let prevDash = false;

  for (let i = 0; i < lower.length; i += 1) {
    const ch = lower[i]!;
    const mapped =
      ch === "ç"
        ? "c"
        : ch === "ğ"
          ? "g"
          : ch === "ı"
            ? "i"
            : ch === "ö"
              ? "o"
              : ch === "ş"
                ? "s"
                : ch === "ü"
                  ? "u"
                  : ch;
    const code = mapped.charCodeAt(0);
    const isAlnum =
      (code >= 97 && code <= 122) || (code >= 48 && code <= 57);
    if (isAlnum) {
      out += mapped;
      prevDash = false;
    } else if (mapped === "-" || mapped === "_" || mapped === "." || mapped === " ") {
      if (!prevDash && out.length > 0) {
        out += "-";
        prevDash = true;
      }
    }
  }

  while (out.endsWith("-")) {
    out = out.slice(0, -1);
  }
  return out;
}

export function buildBaseStudentUsername(
  schoolCode: string,
  schoolNumber: string,
): string {
  const codeSeg = normalizeUsernameSegment(schoolCode).slice(0, 28) || "okul";
  const numSeg = normalizeUsernameSegment(schoolNumber).slice(0, 24) || "ogr";
  const combined = `${codeSeg}.${numSeg}`;
  return combined.length >= 3 ? combined : `${combined}.ogr`;
}

export async function resetStudentPassword(
  db: FarabiDatabase,
  auth: AuthContext,
  studentId: string,
): Promise<StudentPasswordResetResponse> {
  return db.transaction(async (tx) => {
    const [student] = await tx
      .select({
        id: students.id,
        userId: students.userId,
        schoolNumber: students.schoolNumber,
        firstName: students.firstName,
        lastName: students.lastName,
        isActive: students.isActive,
      })
      .from(students)
      .where(
        and(eq(students.id, studentId), eq(students.schoolId, auth.schoolId)),
      )
      .for("update")
      .limit(1);

    if (!student) {
      throw new AppError(
        404,
        "STUDENT_NOT_FOUND",
        "Öğrenci kaydı bulunamadı.",
      );
    }

    const [school] = await tx
      .select({
        code: schools.code,
      })
      .from(schools)
      .where(eq(schools.id, auth.schoolId))
      .limit(1);

    if (!school) {
      throw new AppError(404, "SCHOOL_NOT_FOUND", "Okul kaydı bulunamadı.");
    }

    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(temporaryPassword);
    const now = new Date();

    let username: string;
    let createdAccount = false;

    if (student.userId) {
      // Refuse reset if the linked user holds ANY non-student role in ANY school.
      const userMemberships = await tx
        .select({ role: memberships.role })
        .from(memberships)
        .where(eq(memberships.userId, student.userId));

      const hasPrivilegedRole = userMemberships.some(
        (m) => m.role !== "student",
      );
      if (hasPrivilegedRole) {
        throw new AppError(
          403,
          "FORBIDDEN_TARGET_ROLE",
          "Bu işlem yalnızca öğrenci rolündeki hesaplar için uygulanabilir. Personel parolası buradan sıfırlanamaz.",
        );
      }

      const [updatedUser] = await tx
        .update(users)
        .set({
          passwordHash,
          mustChangePassword: true,
          updatedAt: now,
          ...(student.isActive ? { isActive: true } : {}),
        })
        .where(eq(users.id, student.userId))
        .returning({ id: users.id, username: users.username });

      if (!updatedUser) {
        throw new AppError(
          404,
          "STUDENT_USER_NOT_FOUND",
          "Öğrenciye bağlı kullanıcı hesabı bulunamadı.",
        );
      }

      username = updatedUser.username;

      // Revoke ALL active refresh tokens for this user.
      await tx
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(refreshTokens.userId, student.userId),
            isNull(refreshTokens.revokedAt),
          ),
        );
    } else {
      const baseUsername = buildBaseStudentUsername(
        school.code,
        student.schoolNumber,
      );
      let candidate = baseUsername;
      let attempt = 1;

      while (attempt <= 50) {
        const existingUser = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.username, candidate))
          .limit(1);
        if (existingUser.length === 0) {
          break;
        }
        attempt += 1;
        const suffix = `.${attempt}`;
        candidate = `${baseUsername.slice(0, 64 - suffix.length)}${suffix}`;
      }

      const [insertedUser] = await tx
        .insert(users)
        .values({
          username: candidate,
          email: null,
          passwordHash,
          mustChangePassword: true,
          fullName: joinFullName(student.firstName, student.lastName),
          isActive: student.isActive,
        })
        .returning({ id: users.id, username: users.username });

      if (!insertedUser) {
        throw new AppError(
          500,
          "STUDENT_ACCOUNT_PROVISION_FAILED",
          "Öğrenci giriş hesabı oluşturulamadı.",
        );
      }

      await tx.insert(memberships).values({
        schoolId: auth.schoolId,
        userId: insertedUser.id,
        role: "student",
        isActive: student.isActive,
      });

      await tx
        .update(students)
        .set({
          userId: insertedUser.id,
          updatedAt: now,
        })
        .where(
          and(eq(students.id, student.id), eq(students.schoolId, auth.schoolId)),
        );

      username = insertedUser.username;
      createdAccount = true;
    }

    // KVKK: never write temporaryPassword, username, or student PII into audit_logs.
    await writeAuditLog(tx, {
      schoolId: auth.schoolId,
      actorUserId: auth.userId,
      action: "student.password_reset",
      entityType: "student",
      entityId: student.id,
      metadataJson: { createdAccount },
    });

    return {
      studentId: student.id,
      schoolCode: school.code,
      username,
      temporaryPassword,
      createdAccount,
    };
  });
}

function resolveClassTarget(input: {
  grade?: string;
  section?: string;
  gradeSection?: string;
}): { grade: string; section: string | null } {
  if (input.gradeSection) {
    const parsed = parseGradeSection(input.gradeSection);
    if (!parsed) {
      throw new AppError(
        400,
        "INVALID_GRADE_SECTION",
        "Sınıf / Şube filtresi '9/A' biçiminde olmalıdır.",
      );
    }
    return { grade: parsed.grade, section: parsed.section };
  }
  if (!input.grade) {
    throw new AppError(
      400,
      "INVALID_GRADE_SECTION",
      "Sınıf veya sınıf/şube bilgisi zorunludur.",
    );
  }
  return { grade: input.grade, section: input.section ?? null };
}

/**
 * Single-transaction bulk deactivation by grade or grade/section (e.g. graduating 12th graders).
 * Preserves all historical loan records and aborts cleanly if any targeted student has an open loan
 * or is linked to a staff account.
 */
export async function bulkDeactivateStudentsByClass(
  db: FarabiDatabase,
  auth: AuthContext,
  input: BulkDeactivateStudentsRequest,
): Promise<BulkDeactivateStudentsResponse> {
  const { grade, section } = resolveClassTarget(input);

  return transactionWithDeadlockRetry(db, async (tx) => {
    const conditions: SQL[] = [
      eq(students.schoolId, auth.schoolId),
      eq(students.isActive, true),
      eq(students.grade, grade),
    ];
    if (section) {
      conditions.push(eq(students.section, section));
    }

    const targets = await tx
      .select({
        id: students.id,
        userId: students.userId,
      })
      .from(students)
      .where(and(...conditions))
      .orderBy(asc(students.id))
      .for("update");

    if (targets.length === 0) {
      const label = section ? formatGradeSection(grade, section) : `${grade}. sınıf`;
      throw new AppError(
        404,
        "NO_ACTIVE_STUDENTS_IN_CLASS",
        `${label} için pasife alınacak aktif öğrenci bulunamadı.`,
      );
    }

    const targetIds = targets.map((t) => t.id);

    const activeLoanRows = await tx
      .select({
        studentId: loans.studentId,
      })
      .from(loans)
      .where(
        and(
          eq(loans.schoolId, auth.schoolId),
          inArray(loans.studentId, targetIds),
          isNull(loans.returnedAt),
        ),
      );

    const studentsWithLoans = new Set(
      activeLoanRows
        .map((r) => r.studentId)
        .filter((id): id is string => id !== null),
    );

    if (studentsWithLoans.size > 0) {
      throw new AppError(
        409,
        "STUDENT_HAS_ACTIVE_LOANS",
        `${studentsWithLoans.size} öğrencinin iade edilmemiş aktif ödünç kitabı bulunduğu için toplu pasife alma işlemi yapılamadı. Önce iade işlemlerini tamamlayın.`,
        { studentsWithActiveLoansCount: studentsWithLoans.size },
      );
    }

    const now = new Date();

    // Disable linked student logins (refuses if any target is linked to a staff role).
    for (const target of targets) {
      if (target.userId) {
        await setStudentLoginActive(tx, {
          schoolId: auth.schoolId,
          userId: target.userId,
          isActive: false,
          now,
        });
      }
    }

    // Soft-deactivate students and immediately clear hashed 6-digit card codes.
    await tx
      .update(students)
      .set({
        isActive: false,
        cardCodeHash: null,
        cardCodeIssuedAt: null,
        updatedAt: now,
      })
      .where(
        and(eq(students.schoolId, auth.schoolId), inArray(students.id, targetIds)),
      );

    const revokedCardRows = await tx
      .update(libraryCards)
      .set({
        status: "revoked",
        revokedAt: now,
        revokedBy: auth.userId,
      })
      .where(
        and(
          eq(libraryCards.schoolId, auth.schoolId),
          inArray(libraryCards.studentId, targetIds),
          eq(libraryCards.status, "active"),
        ),
      )
      .returning({ id: libraryCards.id });

    let cancelledReservationsCount = 0;
    for (const target of targets) {
      cancelledReservationsCount += await cancelStudentReservationsInTx(tx, {
        schoolId: auth.schoolId,
        actorUserId: auth.userId,
        studentId: target.id,
      });
    }

    // KVKK: log aggregate counts only — zero student PII.
    await writeAuditLog(tx, {
      schoolId: auth.schoolId,
      actorUserId: auth.userId,
      action: "STUDENT_BULK_DEACTIVATE",
      entityType: "school",
      entityId: auth.schoolId,
      metadataJson: {
        deactivatedCount: targets.length,
        revokedCardsCount: revokedCardRows.length,
        cancelledReservationsCount,
      },
    });

    return {
      deactivatedCount: targets.length,
      revokedCardsCount: revokedCardRows.length,
      cancelledReservationsCount,
      grade,
      section,
    };
  });
}

function allocateUniqueStudentBarcode(
  studentId: string,
  schoolNumber: string,
  usedBarcodes: Set<string>,
): string {
  const base = buildStudentCardBarcodeBase(schoolNumber);
  if (!usedBarcodes.has(base)) {
    usedBarcodes.add(base);
    return base;
  }

  const idToken = studentId.replace(/-/g, "").toUpperCase();
  const detCandidate = `${base.slice(0, 26)}${idToken.slice(0, 6)}`;
  if (!usedBarcodes.has(detCandidate)) {
    usedBarcodes.add(detCandidate);
    return detCandidate;
  }

  for (let suffix = 2; suffix <= 9999; suffix += 1) {
    const suffixStr = String(suffix);
    const candidate = `${base.slice(0, 32 - suffixStr.length)}${suffixStr}`;
    if (!usedBarcodes.has(candidate)) {
      usedBarcodes.add(candidate);
      return candidate;
    }
  }

  throw new AppError(
    500,
    "CARD_BARCODE_ALLOCATION_FAILED",
    "Benzersiz öğrenci kart barkodu üretilemedi.",
  );
}

async function tryEmbedSchoolLogo(
  pdfDoc: PDFDocument,
  logoDataUrl: string | null | undefined,
): Promise<PDFImage | null> {
  if (!logoDataUrl) {
    return null;
  }
  try {
    if (logoDataUrl.startsWith("data:image/png;base64,")) {
      const bytes = Buffer.from(
        logoDataUrl.slice("data:image/png;base64,".length),
        "base64",
      );
      return await pdfDoc.embedPng(bytes);
    }
    if (logoDataUrl.startsWith("data:image/jpeg;base64,")) {
      const bytes = Buffer.from(
        logoDataUrl.slice("data:image/jpeg;base64,".length),
        "base64",
      );
      return await pdfDoc.embedJpg(bytes);
    }
    // WebP or unsupported formats gracefully fall back to text-only header.
    return null;
  } catch {
    return null;
  }
}

interface PrintableCardEntry {
  fullName: string;
  schoolNumber: string;
  grade: string;
  section: string;
  cardBarcode: string;
  plainCardCode: string;
}

/**
 * Transactionally issues or rotates 6-digit numeric card codes (persisting only salted scrypt hashes)
 * and renders an A4 2×5 (10 cards/page) cut-out PDF with pure-TS vector Code 128 barcodes.
 */
export async function issueAndGenerateStudentCardsPdf(
  db: FarabiDatabase,
  auth: AuthContext,
  input: IssueStudentCardsPdfParsed,
): Promise<{
  buffer: Buffer;
  filename: string;
  cardCount: number;
  rotatedCount: number;
  pageCount: number;
}> {
  const { schoolRow, cards, rotatedCount } = await db.transaction(async (tx) => {
    const [school] = await tx
      .select({
        code: schools.code,
        name: schools.name,
        logoDataUrl: schools.logoDataUrl,
      })
      .from(schools)
      .where(eq(schools.id, auth.schoolId))
      .limit(1);

    if (!school) {
      throw new AppError(404, "SCHOOL_NOT_FOUND", "Okul kaydı bulunamadı.");
    }

    const conditions: SQL[] = [
      eq(students.schoolId, auth.schoolId),
      eq(students.isActive, true),
    ];

    if (input.mode === "unissued") {
      conditions.push(isNull(students.cardCodeHash));
    } else if (input.mode === "class") {
      const { grade, section } = resolveClassTarget({
        grade: input.grade,
        section: input.section,
        gradeSection: input.gradeSection,
      });
      conditions.push(eq(students.grade, grade));
      if (section) {
        conditions.push(eq(students.section, section));
      }
    } else if (input.mode === "selected") {
      const ids = [...new Set(input.studentIds ?? [])];
      if (ids.length === 0) {
        throw new AppError(
          400,
          "NO_STUDENTS_SELECTED",
          "Kart basımı için en az bir öğrenci seçilmelidir.",
        );
      }
      conditions.push(inArray(students.id, ids));
    }

    const targetStudents = await tx
      .select({
        id: students.id,
        userId: students.userId,
        schoolNumber: students.schoolNumber,
        firstName: students.firstName,
        lastName: students.lastName,
        grade: students.grade,
        section: students.section,
        cardCodeHash: students.cardCodeHash,
        cardCodeIssuedAt: students.cardCodeIssuedAt,
        cardBarcode: students.cardBarcode,
      })
      .from(students)
      .where(and(...conditions))
      .orderBy(
        asc(students.grade),
        asc(students.section),
        asc(students.schoolNumber),
        asc(students.id),
      )
      .limit(STUDENT_CARDS_PDF_MAX_CARDS)
      .for("update");

    if (targetStudents.length === 0) {
      if (input.mode === "unissued") {
        throw new AppError(
          404,
          "NO_UNISSUED_STUDENTS",
          "Kart kodu bekleyen aktif öğrenci bulunamadı.",
        );
      }
      throw new AppError(
        404,
        "NO_STUDENTS_FOUND",
        "Seçilen kriterlere uygun aktif öğrenci bulunamadı.",
      );
    }

    const alreadyIssuedCount = targetStudents.filter(
      (s) => s.cardCodeHash !== null,
    ).length;

    if (alreadyIssuedCount > 0 && !input.confirmReprint) {
      throw new AppError(
        409,
        "CARD_CODE_REPRINT_CONFIRMATION_REQUIRED",
        `${alreadyIssuedCount} öğrencinin mevcut kart kodu zaten tanımlı. Yeniden basım yapıldığında önceki 6 haneli kart kodları anında geçersiz olacaktır.`,
        {
          alreadyIssuedCount,
          totalCount: targetStudents.length,
        },
      );
    }

    const needsBarcodeAllocation = targetStudents.some(
      (s) => s.cardBarcode === null,
    );
    const usedBarcodes = new Set<string>();
    if (needsBarcodeAllocation) {
      const existingBarcodes = await tx
        .select({ cardBarcode: students.cardBarcode })
        .from(students)
        .where(
          and(
            eq(students.schoolId, auth.schoolId),
            isNotNull(students.cardBarcode),
          ),
        );
      for (const row of existingBarcodes) {
        if (row.cardBarcode) {
          usedBarcodes.add(row.cardBarcode);
        }
      }
    }

    const now = new Date();
    const printableCards: PrintableCardEntry[] = [];

    // Hash sequentially to stay well within the pilot client/server RAM budget.
    for (const student of targetStudents) {
      const plainCardCode = generateStudentCardCode();
      const cardCodeHash = await hashStudentCardCode(plainCardCode);
      const cardCodeIssuedAt = new Date(
        Math.max(now.getTime(), (student.cardCodeIssuedAt?.getTime() ?? 0) + 1),
      );
      const cardBarcode =
        student.cardBarcode ??
        allocateUniqueStudentBarcode(
          student.id,
          student.schoolNumber,
          usedBarcodes,
        );

      await tx
        .update(students)
        .set({
          cardCodeHash,
          cardCodeIssuedAt,
          cardBarcode,
          updatedAt: cardCodeIssuedAt,
        })
        .where(
          and(eq(students.id, student.id), eq(students.schoolId, auth.schoolId)),
        );

      if (student.userId) {
        await revokeSessionsInTx(tx, {
          schoolId: auth.schoolId,
          userId: student.userId,
          now: cardCodeIssuedAt,
        });
      }

      printableCards.push({
        fullName: joinFullName(student.firstName, student.lastName),
        schoolNumber: student.schoolNumber,
        grade: student.grade,
        section: student.section,
        cardBarcode,
        plainCardCode,
      });
    }

    // KVKK: never write student names, school numbers, barcodes, or plaintext card codes into audit_logs.
    await writeAuditLog(tx, {
      schoolId: auth.schoolId,
      actorUserId: auth.userId,
      action: "STUDENT_CARD_CODES_ISSUED_PDF",
      entityType: "school",
      entityId: auth.schoolId,
      metadataJson: {
        mode: input.mode,
        cardCount: printableCards.length,
        rotatedCount: alreadyIssuedCount,
      },
    });

    return {
      schoolRow: school,
      cards: printableCards,
      rotatedCount: alreadyIssuedCount,
    };
  });

  const { regular: regularBytes, bold: boldBytes } = await loadBundledFonts();
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  pdfDoc.setTitle("FARABİ Öğrenci Kütüphane Kartları");
  pdfDoc.setCreator("FARABİ");

  const fontRegular = await pdfDoc.embedFont(regularBytes, { subset: true });
  const fontBold = await pdfDoc.embedFont(boldBytes, { subset: true });
  const logoImage = await tryEmbedSchoolLogo(pdfDoc, schoolRow.logoDataUrl);

  // A4 2x5 grid = 10 cut-out cards per page (88 x 52 mm)
  const cols = 2;
  const rowsPerPage = 5;
  const perPage = cols * rowsPerPage;
  const cardWidthPt = 88 * MM_TO_PT;
  const cardHeightPt = 52 * MM_TO_PT;
  const colGapPt = 8 * MM_TO_PT;
  const rowGapPt = 4 * MM_TO_PT;
  const marginLeftPt =
    (A4_WIDTH_PT - (cols * cardWidthPt + (cols - 1) * colGapPt)) / 2;
  const marginTopPt =
    (A4_HEIGHT_PT -
      (rowsPerPage * cardHeightPt + (rowsPerPage - 1) * rowGapPt)) /
    2;

  const pageCount = Math.ceil(cards.length / perPage);

  const borderColor = rgb(0.58, 0.64, 0.72);
  const headerBg = rgb(0.11, 0.31, 0.56);
  const headerEyebrow = rgb(0.84, 0.91, 1);
  const headerTextColor = rgb(1, 1, 1);
  const textPrimary = rgb(0.08, 0.1, 0.13);
  const textMuted = rgb(0.32, 0.36, 0.42);
  const dividerColor = rgb(0.84, 0.87, 0.91);
  const pinBoxBg = rgb(0.95, 0.97, 0.99);
  const pinBoxBorder = rgb(0.24, 0.36, 0.54);

  const fitText = (
    font: typeof fontRegular,
    text: string,
    size: number,
    maxWidth: number,
  ): string => {
    const clean = text.replace(/\s+/g, " ").trim();
    if (font.widthOfTextAtSize(clean, size) <= maxWidth) {
      return clean;
    }
    let trimmed = clean;
    while (trimmed.length > 1) {
      trimmed = trimmed.slice(0, -1).trimEnd();
      const candidate = `${trimmed}…`;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        return candidate;
      }
    }
    return "…";
  };

  let currentPage = pdfDoc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);

  for (let idx = 0; idx < cards.length; idx += 1) {
    const pageIndex = Math.floor(idx / perPage);
    if (pageIndex > 0 && idx % perPage === 0) {
      currentPage = pdfDoc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
    }

    const slot = idx % perPage;
    const col = slot % cols;
    const row = Math.floor(slot / cols);

    const x = marginLeftPt + col * (cardWidthPt + colGapPt);
    const yTop = A4_HEIGHT_PT - marginTopPt - row * (cardHeightPt + rowGapPt);
    const y = yTop - cardHeightPt;

    // Outer dashed cut guide
    currentPage.drawRectangle({
      x,
      y,
      width: cardWidthPt,
      height: cardHeightPt,
      color: rgb(1, 1, 1),
      borderColor,
      borderWidth: 0.75,
      borderDashArray: [3, 2],
    });

    // Header band
    const headerHeightPt = 25;
    currentPage.drawRectangle({
      x: x + 0.5,
      y: yTop - headerHeightPt,
      width: cardWidthPt - 1,
      height: headerHeightPt - 0.5,
      color: headerBg,
    });

    let headerTextX = x + 8;
    if (logoImage) {
      const boxSize = 18;
      const boxX = x + 6;
      const boxY = yTop - headerHeightPt + (headerHeightPt - boxSize) / 2;
      currentPage.drawRectangle({
        x: boxX,
        y: boxY,
        width: boxSize,
        height: boxSize,
        color: rgb(1, 1, 1),
      });
      const ratio = logoImage.width / logoImage.height;
      let drawW = boxSize - 2;
      let drawH = drawW / ratio;
      if (drawH > boxSize - 2) {
        drawH = boxSize - 2;
        drawW = drawH * ratio;
      }
      currentPage.drawImage(logoImage, {
        x: boxX + (boxSize - drawW) / 2,
        y: boxY + (boxSize - drawH) / 2,
        width: drawW,
        height: drawH,
      });
      headerTextX = boxX + boxSize + 5;
    }

    const headerMaxW = x + cardWidthPt - headerTextX - 7;
    currentPage.drawText("FARABİ • ÖĞRENCİ KÜTÜPHANE KARTI", {
      x: headerTextX,
      y: yTop - 9.5,
      size: 5.6,
      font: fontBold,
      color: headerEyebrow,
    });

    currentPage.drawText(
      fitText(fontBold, schoolRow.name, 8, headerMaxW),
      {
        x: headerTextX,
        y: yTop - 20,
        size: 8,
        font: fontBold,
        color: headerTextColor,
      },
    );

    const item = cards[idx]!;

    // Compact corner box for 6-digit Kart Kodu
    const pinBoxW = 78;
    const pinBoxH = 19;
    const pinBoxX = x + cardWidthPt - 8 - pinBoxW;
    const pinBoxY = yTop - headerHeightPt - 24;
    currentPage.drawRectangle({
      x: pinBoxX,
      y: pinBoxY,
      width: pinBoxW,
      height: pinBoxH,
      color: pinBoxBg,
      borderColor: pinBoxBorder,
      borderWidth: 0.75,
    });

    const pinText = `Kart Kodu: ${item.plainCardCode}`;
    const pinFontSize = 7.2;
    const pinTextW = fontBold.widthOfTextAtSize(pinText, pinFontSize);
    currentPage.drawText(pinText, {
      x: pinBoxX + (pinBoxW - pinTextW) / 2,
      y: pinBoxY + 6.2,
      size: pinFontSize,
      font: fontBold,
      color: textPrimary,
    });

    // Student Turkish UTF-8 name (left of PIN box)
    const nameMaxW = Math.max(40, pinBoxX - (x + 8) - 6);
    currentPage.drawText(fitText(fontBold, item.fullName, 10, nameMaxW), {
      x: x + 8,
      y: yTop - headerHeightPt - 17,
      size: 10,
      font: fontBold,
      color: textPrimary,
    });

    // School number & class/section line
    const metaLine = `Okul No: ${item.schoolNumber}  ·  Sınıf / Şube: ${formatGradeSection(item.grade, item.section)}`;
    currentPage.drawText(
      fitText(fontRegular, metaLine, 7.2, cardWidthPt - 16),
      {
        x: x + 8,
        y: yTop - headerHeightPt - 36,
        size: 7.2,
        font: fontRegular,
        color: textMuted,
      },
    );

    // Subtle divider above vector barcode zone
    const dividerY = yTop - headerHeightPt - 43;
    currentPage.drawLine({
      start: { x: x + 8, y: dividerY },
      end: { x: x + cardWidthPt - 8, y: dividerY },
      thickness: 0.5,
      color: dividerColor,
    });

    // Pure-TS vector Code 128 barcode with >= 10-module quiet zones on both sides
    const encoded = encodeCode128(item.cardBarcode);
    const plateX = x + 6;
    const plateW = cardWidthPt - 12;
    const plateY = y + 20;
    const plateH = 50;

    currentPage.drawRectangle({
      x: plateX,
      y: plateY,
      width: plateW,
      height: plateH,
      color: rgb(1, 1, 1),
    });

    const totalWithQuiet =
      encoded.totalModules + encoded.quietZoneModules * 2;
    const moduleWidthPt = Math.min(1.5, (plateW - 6) / totalWithQuiet);
    const barcodeDrawW = encoded.totalModules * moduleWidthPt;
    const barcodeStartX = x + (cardWidthPt - barcodeDrawW) / 2;
    const barcodeY = plateY + 4;
    const barcodeH = plateH - 8;

    for (const bar of encoded.bars) {
      currentPage.drawRectangle({
        x: barcodeStartX + bar.x * moduleWidthPt,
        y: barcodeY,
        width: bar.width * moduleWidthPt,
        height: barcodeH,
        color: rgb(0, 0, 0),
      });
    }

    // Human-readable uppercase ASCII barcode caption
    const captionSize = 7;
    const captionW = fontBold.widthOfTextAtSize(item.cardBarcode, captionSize);
    currentPage.drawText(item.cardBarcode, {
      x: x + (cardWidthPt - captionW) / 2,
      y: y + 9,
      size: captionSize,
      font: fontBold,
      color: textPrimary,
    });
  }

  const pdfBytes = await pdfDoc.save();
  const filename = `farabi-ogrenci-kart-kodlari-${formatIsoDate(new Date())}.pdf`;

  return {
    buffer: Buffer.from(pdfBytes),
    filename,
    cardCount: cards.length,
    rotatedCount,
    pageCount,
  };
}


