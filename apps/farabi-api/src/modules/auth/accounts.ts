import { eq } from "drizzle-orm";
import type { UserRole } from "@farabi/shared";
import { memberships, schools, users } from "../../db/index";
import { AppError } from "../../errors";
import type { DbOrTx } from "../inventory-helpers";
import { revokeSessionsInTx } from "./login-access";

export async function getSchoolCode(tx: DbOrTx, schoolId: string): Promise<string> {
  const [school] = await tx
    .select({ code: schools.code })
    .from(schools)
    .where(eq(schools.id, schoolId))
    .limit(1);
  if (!school) {
    throw new AppError(404, "SCHOOL_NOT_FOUND", "Okul kaydı bulunamadı.");
  }
  return school.code;
}

/** Opens an account whose owner has to replace the given temporary password at the first login. */
export async function createAccountInTx(
  tx: DbOrTx,
  params: {
    schoolId: string;
    username: string;
    fullName: string;
    role: UserRole;
    temporaryPasswordHash: string;
  },
): Promise<{ userId: string; fullName: string; username: string }> {
  const [user] = await tx
    .insert(users)
    .values({
      username: params.username,
      passwordHash: params.temporaryPasswordHash,
      mustChangePassword: true,
      fullName: params.fullName,
    })
    .onConflictDoNothing({ target: users.username })
    .returning({
      userId: users.id,
      fullName: users.fullName,
      username: users.username,
    });
  if (!user) {
    // Usernames are shared by all schools: say no more than that this one is taken.
    throw new AppError(
      409,
      "USERNAME_TAKEN",
      "Bu kullanıcı adı kullanılıyor. Lütfen başka bir kullanıcı adı seçin.",
    );
  }
  await tx.insert(memberships).values({
    schoolId: params.schoolId,
    userId: user.userId,
    role: params.role,
  });
  return user;
}

/**
 * Replaces the password with a temporary one and ends the sessions at this school. The caller must
 * hold a FOR UPDATE lock on the `memberships` row.
 */
export async function setTemporaryPasswordInTx(
  tx: DbOrTx,
  params: { schoolId: string; userId: string; temporaryPasswordHash: string },
): Promise<void> {
  // Before the sessions: this waits for a password change in progress, whose new session has
  // to end as well. A change that waits for this one finds its old password gone and fails.
  const now = new Date();
  await tx
    .update(users)
    .set({
      passwordHash: params.temporaryPasswordHash,
      mustChangePassword: true,
      updatedAt: now,
    })
    .where(eq(users.id, params.userId));
  await revokeSessionsInTx(tx, {
    schoolId: params.schoolId,
    userId: params.userId,
    now,
  });
}
