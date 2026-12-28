import { and, asc, count, eq, inArray, isNull, notInArray, or, sql } from "drizzle-orm";
import type {
  CreateTeacherInput,
  PaginatedTeacherAccountsResponse,
  TeacherAccountDto,
  TeacherAccountsListQuery,
  TeacherCredentialsResponse,
  UserRole,
} from "@farabi/shared";
import {
  loans,
  memberships,
  students,
  users,
  type FarabiDatabase,
} from "../../db/index";
import { transactionWithDeadlockRetry } from "../../db/transaction";
import { AppError } from "../../errors";
import {
  createAccountInTx,
  getSchoolCode,
  setTemporaryPasswordInTx,
} from "../auth/accounts";
import { generateTemporaryPassword, hashPassword } from "../auth/crypto";
import { setLoginActiveInTx } from "../auth/login-access";
import { cancelStudentReservationsInTx } from "../circulation/service";
import {
  escapeIlikePattern,
  searchMatches,
  writeAuditLog,
  type DbOrTx,
} from "../inventory-helpers";

interface StaffContext {
  readonly schoolId: string;
  readonly userId: string;
}

/** Both switches have to be on for a login or a loan. */
const isAccountActive = sql<boolean>`(${memberships.isActive} AND ${users.isActive})`;

const teacherColumns = {
  userId: users.id,
  fullName: users.fullName,
  username: users.username,
  isActive: isAccountActive,
};

async function countOpenLoans(
  executor: DbOrTx,
  schoolId: string,
  teacherUserIds: string[],
): Promise<Map<string | null, number>> {
  const rows = await executor
    .select({ userId: loans.borrowerUserId, open: count() })
    .from(loans)
    .where(
      and(
        eq(loans.schoolId, schoolId),
        inArray(loans.borrowerUserId, teacherUserIds),
        isNull(loans.returnedAt),
      ),
    )
    .groupBy(loans.borrowerUserId);
  return new Map(rows.map((row) => [row.userId, row.open]));
}

export async function listTeacherAccounts(
  db: FarabiDatabase,
  schoolId: string,
  query: TeacherAccountsListQuery,
): Promise<PaginatedTeacherAccountsResponse> {
  const pattern =
    query.q === undefined ? undefined : `%${escapeIlikePattern(query.q)}%`;
  const isListed = and(
    eq(memberships.schoolId, schoolId),
    eq(memberships.role, "teacher"),
    query.isActive === "all"
      ? undefined
      : eq(isAccountActive, query.isActive === "true"),
    pattern === undefined
      ? undefined
      : or(
          searchMatches(users.fullName, pattern),
          searchMatches(users.username, pattern),
        ),
  );

  const [counted] = await db
    .select({ total: count() })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(isListed);
  const total = counted?.total ?? 0;
  const rows = await db
    .select(teacherColumns)
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(isListed)
    .orderBy(asc(users.fullName), asc(users.id))
    .limit(query.limit)
    .offset((query.page - 1) * query.limit);
  const openLoans = await countOpenLoans(
    db,
    schoolId,
    rows.map((row) => row.userId),
  );

  return {
    items: rows.map((row) => ({
      ...row,
      activeLoanCount: openLoans.get(row.userId) ?? 0,
    })),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function createTeacher(
  db: FarabiDatabase,
  auth: StaffContext,
  input: CreateTeacherInput,
): Promise<TeacherCredentialsResponse> {
  const temporaryPassword = generateTemporaryPassword();
  const temporaryPasswordHash = await hashPassword(temporaryPassword);

  return db.transaction(async (tx) => {
    const schoolCode = await getSchoolCode(tx, auth.schoolId);
    const user = await createAccountInTx(tx, {
      schoolId: auth.schoolId,
      username: input.username,
      fullName: input.fullName,
      role: "teacher",
      temporaryPasswordHash,
    });

    // KVKK: neither the name, the username nor the password goes into audit_logs.
    await writeAuditLog(tx, {
      schoolId: auth.schoolId,
      actorUserId: auth.userId,
      action: "TEACHER_CREATED",
      entityType: "user",
      entityId: user.userId,
      metadataJson: {},
    });

    return {
      teacher: { ...user, isActive: true, activeLoanCount: 0 },
      schoolCode,
      temporaryPassword,
    };
  });
}

/**
 * Opens or closes a teacher's account at the school. Closing waits for the teacher's books, ends
 * the sessions and gives up reservations of a student record that shares the login.
 */
export async function setTeacherActive(
  db: FarabiDatabase,
  auth: StaffContext,
  teacherUserId: string,
  isActive: boolean,
): Promise<TeacherAccountDto> {
  return transactionWithDeadlockRetry(db, async (tx) => {
    // Teachers have no reservations, but the same login may belong to a student record. Students
    // are locked before anything else, as everywhere.
    const linkedStudents = await tx
      .select({ id: students.id })
      .from(students)
      .where(
        and(
          eq(students.schoolId, auth.schoolId),
          eq(students.userId, teacherUserId),
        ),
      )
      .orderBy(asc(students.id))
      .for("update");

    // Lending locks the same row, so no book goes out while the account is being closed.
    const [teacher] = await tx
      .select(teacherColumns)
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.schoolId, auth.schoolId),
          eq(memberships.userId, teacherUserId),
          eq(memberships.role, "teacher"),
        ),
      )
      .limit(1)
      .for("update", { of: memberships });
    if (!teacher) {
      throw new AppError(404, "TEACHER_NOT_FOUND", "Öğretmen kaydı bulunamadı.");
    }

    const openLoans = await countOpenLoans(tx, auth.schoolId, [teacherUserId]);
    const activeLoanCount = openLoans.get(teacherUserId) ?? 0;
    if (teacher.isActive === isActive) {
      return { ...teacher, activeLoanCount };
    }
    if (!isActive && activeLoanCount > 0) {
      throw new AppError(
        409,
        "TEACHER_HAS_ACTIVE_LOANS",
        "Aktif ödünç kitabı bulunan öğretmen pasife alınamaz. Önce iade işlemlerini tamamlayın.",
      );
    }

    await setLoginActiveInTx(tx, {
      schoolId: auth.schoolId,
      userId: teacherUserId,
      isActive,
      now: new Date(),
    });

    let cancelledReservationsCount = 0;
    if (!isActive) {
      for (const student of linkedStudents) {
        cancelledReservationsCount += await cancelStudentReservationsInTx(tx, {
          schoolId: auth.schoolId,
          actorUserId: auth.userId,
          studentId: student.id,
        });
      }
    }

    await writeAuditLog(tx, {
      schoolId: auth.schoolId,
      actorUserId: auth.userId,
      action: isActive ? "TEACHER_REACTIVATED" : "TEACHER_DEACTIVATED",
      entityType: "user",
      entityId: teacherUserId,
      metadataJson: isActive ? {} : { cancelledReservationsCount },
    });

    return { ...teacher, isActive, activeLoanCount };
  });
}

/** A password works at every school, so nobody with more rights than these gets one from here. */
const RESETTABLE_ROLES: UserRole[] = ["teacher", "student"];

/** Roles at the own school that are refused by name; the others are no teachers at all. */
const LIBRARY_STAFF_ROLES: readonly UserRole[] = ["school_admin", "librarian"];

/** Replaces an active teacher's password with a temporary one, which is returned only here. */
export async function resetTeacherPassword(
  db: FarabiDatabase,
  auth: StaffContext,
  teacherUserId: string,
): Promise<TeacherCredentialsResponse> {
  const temporaryPassword = generateTemporaryPassword();
  const temporaryPasswordHash = await hashPassword(temporaryPassword);

  return transactionWithDeadlockRetry(db, async (tx) => {
    // The same row that deactivation locks.
    const [member] = await tx
      .select({ ...teacherColumns, role: memberships.role })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.schoolId, auth.schoolId),
          eq(memberships.userId, teacherUserId),
        ),
      )
      .limit(1)
      .for("update", { of: memberships });
    if (!member || (member.role !== "teacher" && !LIBRARY_STAFF_ROLES.includes(member.role))) {
      throw new AppError(404, "TEACHER_NOT_FOUND", "Öğretmen kaydı bulunamadı.");
    }
    const { role: _role, ...teacher } = member;

    const [staffMembership] = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, teacherUserId),
          notInArray(memberships.role, RESETTABLE_ROLES),
        ),
      )
      .limit(1);
    if (staffMembership) {
      throw new AppError(
        409,
        "TEACHER_HAS_STAFF_ROLE",
        "Bu hesabın öğretmenlik dışında bir yetkisi var; parolası buradan sıfırlanamaz.",
      );
    }
    if (!teacher.isActive) {
      throw new AppError(
        409,
        "TEACHER_INACTIVE",
        "Pasif durumdaki öğretmenin parolası sıfırlanamaz. Önce hesabı yeniden etkinleştirin.",
      );
    }

    await setTemporaryPasswordInTx(tx, {
      schoolId: auth.schoolId,
      userId: teacherUserId,
      temporaryPasswordHash,
    });

    // KVKK: neither the name, the username nor the password goes into audit_logs.
    await writeAuditLog(tx, {
      schoolId: auth.schoolId,
      actorUserId: auth.userId,
      action: "TEACHER_PASSWORD_RESET",
      entityType: "user",
      entityId: teacherUserId,
      metadataJson: {},
    });

    const openLoans = await countOpenLoans(tx, auth.schoolId, [teacherUserId]);
    return {
      teacher: {
        ...teacher,
        activeLoanCount: openLoans.get(teacherUserId) ?? 0,
      },
      schoolCode: await getSchoolCode(tx, auth.schoolId),
      temporaryPassword,
    };
  });
}
