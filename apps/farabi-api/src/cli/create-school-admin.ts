/**
 * One-time production bootstrap: creates the first school and its administrator.
 * Runs inside the farabi-api container (see docs/lan-deployment.md).
 *
 * Prompts for its input so the password never appears in process arguments,
 * environment variables or shell history. Piped stdin (one answer per line) also works.
 */
import { newUsernameSchema, strongPasswordSchema } from "@farabi/shared";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  auditLogs,
  createDbClient,
  memberships,
  schools,
  users,
  type FarabiDatabase,
} from "../db/index";
import { hashPassword } from "../modules/auth/crypto";
import { CliError, createPrompter, runCommand } from "./terminal";

const ADMIN_EXISTS_MESSAGE =
  "Bu veritabanında zaten bir okul yöneticisi var. Komut yalnızca ilk kurulumda çalışır; hiçbir değişiklik yapılmadı. Yönetici parolası unutulduysa src/cli/reset-admin-password.ts komutunu kullanın.";

/** Serializes concurrent bootstrap runs ("FRBA"). */
const BOOTSTRAP_LOCK_KEY = 0x46524241;

const requiredText = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${label} boş bırakılamaz.`)
    .max(max, `${label} en fazla ${max} karakter olabilir.`);

const schoolCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    /^[A-Z0-9][A-Z0-9-]{1,63}$/,
    "Okul kodu 2-64 karakter olmalı; yalnızca İngilizce harf, rakam ve tire içerebilir.",
  );

interface BootstrapInput {
  readonly schoolCode: string;
  readonly schoolName: string;
  readonly city: string;
  readonly district: string;
  readonly username: string;
  readonly fullName: string;
  readonly password: string;
}

async function assertNoAdminExists(
  executor: Pick<FarabiDatabase, "select">,
): Promise<void> {
  const [admin] = await executor
    .select({ id: memberships.id })
    .from(memberships)
    .where(eq(memberships.role, "school_admin"))
    .limit(1);
  if (admin) {
    throw new CliError(ADMIN_EXISTS_MESSAGE);
  }
}

async function createFirstSchoolAdmin(
  db: FarabiDatabase,
  input: BootstrapInput,
): Promise<void> {
  const passwordHash = await hashPassword(input.password);

  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${BOOTSTRAP_LOCK_KEY})`);
    await assertNoAdminExists(tx);

    const [school] = await tx
      .insert(schools)
      .values({
        code: input.schoolCode,
        name: input.schoolName,
        city: input.city,
        district: input.district,
      })
      .onConflictDoNothing({ target: schools.code })
      .returning({ id: schools.id });
    if (!school) {
      throw new CliError("Bu okul kodu zaten kayıtlı.");
    }

    const [user] = await tx
      .insert(users)
      .values({
        username: input.username,
        passwordHash,
        fullName: input.fullName,
      })
      .onConflictDoNothing({ target: users.username })
      .returning({ id: users.id });
    if (!user) {
      throw new CliError("Bu kullanıcı adı zaten kayıtlı.");
    }

    await tx.insert(memberships).values({
      schoolId: school.id,
      userId: user.id,
      role: "school_admin",
    });
    await tx.insert(auditLogs).values({
      schoolId: school.id,
      actorUserId: user.id,
      action: "SCHOOL_ADMIN_BOOTSTRAPPED",
      entityType: "user",
      entityId: user.id,
    });
  });
}

async function promptForInput(): Promise<BootstrapInput> {
  const prompter = createPrompter();
  try {
    const schoolCode = await prompter.ask("Okul kodu", schoolCodeSchema);
    const schoolName = await prompter.ask("Okul adı", requiredText("Okul adı", 200));
    const city = await prompter.ask("İl", requiredText("İl", 100));
    const district = await prompter.ask("İlçe", requiredText("İlçe", 100));
    const username = await prompter.ask("Yönetici kullanıcı adı", newUsernameSchema);
    const fullName = await prompter.ask(
      "Yönetici adı soyadı",
      requiredText("Ad soyad", 200),
    );
    const password = await prompter.ask(
      "Parola (ekranda görünmez)",
      strongPasswordSchema,
      { hidden: true },
    );
    await prompter.ask(
      "Parola (tekrar)",
      z.string().refine((v) => v === password, "Parolalar eşleşmiyor."),
      { hidden: true },
    );
    return { schoolCode, schoolName, city, district, username, fullName, password };
  } finally {
    prompter.close();
  }
}

async function main(): Promise<void> {
  const { db, pool } = createDbClient();
  try {
    await assertNoAdminExists(db);
    const input = await promptForInput();
    await createFirstSchoolAdmin(db, input);
    console.log(
      `Okul (${input.schoolCode}) ve yönetici hesabı (${input.username}) oluşturuldu. Artık giriş yapabilirsiniz.`,
    );
  } finally {
    await pool.end();
  }
}

runCommand(main);
