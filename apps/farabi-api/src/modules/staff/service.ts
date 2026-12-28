import { and, asc, count, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import {
  STAFF_ROLES,
  type CreateStaffInput,
  type PaginatedStaffAccountsResponse,
  type StaffAccountDto,
  type StaffAccountsListQuery,
  type StaffCredentialsResponse,
  type StaffRole,
} from "@farabi/shared";
import { memberships, users, type FarabiDatabase } from "../../db/index";
import { transactionWithDeadlockRetry } from "../../db/transaction";
import { AppError } from "../../errors";
import {
  createAccountInTx,
  getSchoolCode,
  setTemporaryPasswordInTx,
} from "../auth/accounts";
import { generateTemporaryPassword, hashPassword } from "../auth/crypto";
import { setLoginActiveInTx } from "../auth/login-access";
import {
  escapeIlikePattern,
  searchMatches,
  writeAuditLog,
  type DbOrTx,
} from "../inventory-helpers";

interface AdminContext {
  readonly schoolId: string;
  readonly userId: string;
}

/** Both switches have to be on for a login. */
const isAccountActive = sql<boolean>`(${memberships.isActive} AND ${users.isActive})`;

const staffColumns = {
  userId: users.id,
  fullName: users.fullName,
  username: users.username,
  // Every query below keeps to these roles.
  role: sql<StaffRole>`${memberships.role}`,
  isActive: isAccountActive,
};

export async function listStaffAccounts(
  db: FarabiDatabase,
  schoolId: string,
  query: StaffAccountsListQuery,
): Promise<PaginatedStaffAccountsResponse> {
  const pattern =
    query.q === undefined ? undefined : `%${escapeIlikePattern(query.q)}%`;
  const isListed = and(
    eq(memberships.schoolId, schoolId),
    inArray(memberships.role, [...STAFF_ROLES]),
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
  const items = await db
    .select(staffColumns)
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(isListed)
    // Duty students change every year, so the closed accounts go to the end. The database lists
    // the roles from the most rights to the fewest.
    .orderBy(
      desc(isAccountActive),
      asc(memberships.role),
      asc(users.fullName),
      asc(users.id),
    )
    .limit(query.limit)
    .offset((query.page - 1) * query.limit);

  return {
    items,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function createStaff(
  db: FarabiDatabase,
  auth: AdminContext,
  input: CreateStaffInput,
): Promise<StaffCredentialsResponse> {
  const temporaryPassword = generateTemporaryPassword();
  const temporaryPasswordHash = await hashPassword(temporaryPassword);

  return db.transaction(async (tx) => {
    const schoolCode = await getSchoolCode(tx, auth.schoolId);
    const user = await createAccountInTx(tx, {
      schoolId: auth.schoolId,
      ...input,
      temporaryPasswordHash,
    });
    await auditStaffAction(tx, auth, "STAFF_CREATED", {
      userId: user.userId,
      role: input.role,
    });
    return {
      staff: { ...user, role: input.role, isActive: true },
      schoolCode,
      temporaryPassword,
    };
  });
}

/** Opens or closes the account of another staff member and ends their sessions at the school. */
export async function setStaffActive(
  db: FarabiDatabase,
  auth: AdminContext,
  staffUserId: string,
  isActive: boolean,
): Promise<StaffAccountDto> {
  if (staffUserId === auth.userId) {
    throw new AppError(
      409,
      "OWN_ACCOUNT",
      "Kendi hesabınızı pasife alamazsınız. Bunu başka bir okul yöneticisi yapabilir.",
    );
  }
  return transactionWithDeadlockRetry(db, async (tx) => {
    const staff = await lockStaffForAdmin(tx, auth, staffUserId);
    if (staff.isActive === isActive) {
      return staff;
    }
    await setLoginActiveInTx(tx, {
      schoolId: auth.schoolId,
      userId: staffUserId,
      isActive,
      now: new Date(),
    });
    await auditStaffAction(
      tx,
      auth,
      isActive ? "STAFF_REACTIVATED" : "STAFF_DEACTIVATED",
      staff,
    );
    return { ...staff, isActive };
  });
}

/** Replaces another staff member's password with a temporary one, which is returned only here. */
export async function resetStaffPassword(
  db: FarabiDatabase,
  auth: AdminContext,
  staffUserId: string,
): Promise<StaffCredentialsResponse> {
  if (staffUserId === auth.userId) {
    // It would skip the question for the current password.
    throw new AppError(
      409,
      "OWN_ACCOUNT",
      "Kendi parolanızı buradan sıfırlayamazsınız. “Parola Değiştir” düğmesini kullanın.",
    );
  }
  const temporaryPassword = generateTemporaryPassword();
  const temporaryPasswordHash = await hashPassword(temporaryPassword);

  return transactionWithDeadlockRetry(db, async (tx) => {
    const staff = await lockStaffForAdmin(tx, auth, staffUserId);

    // A password works at every school: this one must not open another school's door.
    const [elsewhere] = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, staffUserId),
          ne(memberships.schoolId, auth.schoolId),
        ),
      )
      .limit(1);
    if (elsewhere) {
      throw new AppError(
        409,
        "STAFF_AT_ANOTHER_SCHOOL",
        "Bu hesap başka bir okulda da kayıtlı; parolası buradan sıfırlanamaz.",
      );
    }
    if (!staff.isActive) {
      throw new AppError(
        409,
        "STAFF_INACTIVE",
        "Pasif durumdaki hesabın parolası sıfırlanamaz. Önce hesabı yeniden etkinleştirin.",
      );
    }

    await setTemporaryPasswordInTx(tx, {
      schoolId: auth.schoolId,
      userId: staffUserId,
      temporaryPasswordHash,
    });
    await auditStaffAction(tx, auth, "STAFF_PASSWORD_RESET", staff);
    return {
      staff,
      schoolCode: await getSchoolCode(tx, auth.schoolId),
      temporaryPassword,
    };
  });
}

/**
 * Locks the staff member together with the administrator who acts, always in the same order, and
 * checks that the latter still is one. Of two administrators who close each other's account at the
 * same moment, the second therefore fails: a school never loses its last administrator.
 */
async function lockStaffForAdmin(
  tx: DbOrTx,
  auth: AdminContext,
  staffUserId: string,
): Promise<StaffAccountDto> {
  const locked = await tx
    .select(staffColumns)
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(
      and(
        eq(memberships.schoolId, auth.schoolId),
        inArray(memberships.userId, [auth.userId, staffUserId]),
        inArray(memberships.role, [...STAFF_ROLES]),
      ),
    )
    .orderBy(asc(memberships.userId))
    .for("update", { of: memberships });

  const actor = locked.find((row) => row.userId === auth.userId);
  if (!actor?.isActive || actor.role !== "school_admin") {
    throw new AppError(
      401,
      "UNAUTHORIZED",
      "Kullanıcı hesabı veya okul üyeliği aktif değil.",
    );
  }
  const staff = locked.find((row) => row.userId === staffUserId);
  if (!staff) {
    throw new AppError(404, "STAFF_NOT_FOUND", "Görevli kaydı bulunamadı.");
  }
  return staff;
}

/** KVKK: the entry holds the role only, neither the name, the username nor the password. */
async function auditStaffAction(
  tx: DbOrTx,
  auth: AdminContext,
  action: string,
  staff: { userId: string; role: StaffRole },
): Promise<void> {
  await writeAuditLog(tx, {
    schoolId: auth.schoolId,
    actorUserId: auth.userId,
    action,
    entityType: "user",
    entityId: staff.userId,
    metadataJson: { role: staff.role },
  });
}
