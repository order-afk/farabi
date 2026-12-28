/**
 * Way back in when no school administrator can sign in any more: gives one of them a temporary
 * password. Runs inside the farabi-api container (see docs/lan-deployment.md); whoever may run it
 * already controls the server. Everyone else's password is reset on the "Görevliler" page.
 */
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { createDbClient, memberships, schools, users, type FarabiDatabase } from "../db/index";
import { setTemporaryPasswordInTx } from "../modules/auth/accounts";
import { generateTemporaryPassword, hashPassword } from "../modules/auth/crypto";
import { writeAuditLog, type DbOrTx } from "../modules/inventory-helpers";
import { CliError, createPrompter, runCommand } from "./terminal";

const NOT_AN_ADMIN_MESSAGE = "Bu kullanıcı adıyla etkin bir okul yöneticisi yok.";

function selectActiveAdmins(executor: DbOrTx) {
  return executor
    .select({
      userId: users.id,
      username: users.username,
      schoolId: schools.id,
      schoolCode: schools.code,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(schools, eq(schools.id, memberships.schoolId))
    .where(
      and(
        eq(memberships.role, "school_admin"),
        eq(memberships.isActive, true),
        eq(users.isActive, true),
      ),
    )
    .orderBy(asc(users.username), asc(schools.code))
    .$dynamic();
}

async function resetAdminPassword(
  db: FarabiDatabase,
  username: string,
): Promise<string> {
  const temporaryPassword = generateTemporaryPassword();
  const temporaryPasswordHash = await hashPassword(temporaryPassword);
  await db.transaction(async (tx) => {
    const locked = await selectActiveAdmins(tx).for("update", { of: memberships });
    const accounts = locked.filter((account) => account.username === username);
    if (accounts.length === 0) {
      throw new CliError(NOT_AN_ADMIN_MESSAGE);
    }
    for (const { schoolId, userId } of accounts) {
      await setTemporaryPasswordInTx(tx, { schoolId, userId, temporaryPasswordHash });
      await writeAuditLog(tx, {
        schoolId,
        actorUserId: null,
        action: "SCHOOL_ADMIN_RECOVERED",
        entityType: "user",
        entityId: userId,
      });
    }
  });
  return temporaryPassword;
}

async function main(): Promise<void> {
  const { db, pool } = createDbClient();
  const prompter = createPrompter();
  try {
    const admins = await selectActiveAdmins(db);
    if (admins.length === 0) {
      throw new CliError(
        "Etkin bir okul yöneticisi hesabı yok. Yeni kurulumda ilk yöneticiyi src/cli/create-school-admin.ts komutuyla oluşturun.",
      );
    }
    console.log("Etkin okul yöneticisi hesapları:");
    for (const { username, schoolCode } of admins) {
      console.log(`  ${username} (${schoolCode})`);
    }
    const username = await prompter.ask(
      "Parolası sıfırlanacak kullanıcı adı",
      z
        .string()
        .trim()
        .toLowerCase()
        .refine(
          (value) => admins.some((admin) => admin.username === value),
          NOT_AN_ADMIN_MESSAGE,
        ),
    );
    const temporaryPassword = await resetAdminPassword(db, username);
    console.log(
      `\nGeçici parola: ${temporaryPassword}\n\n${username} bu parolayla giriş yapınca kendi parolasını belirler. Önceki parola ve açık oturumlar artık geçersiz.`,
    );
  } finally {
    prompter.close();
    await pool.end();
  }
}

runCommand(main);
