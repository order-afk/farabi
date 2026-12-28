import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";

const API_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIGRATIONS_DIR = path.join(API_ROOT, "../../database/migrations");
const PASSWORD = "Sentetik-Parola-2026!";

const ANSWERS = {
  schoolCode: "syn-lise-01",
  schoolName: "Sentetik Anadolu Lisesi",
  city: "Düzce",
  district: "Merkez",
  username: "Okul.Yoneticisi",
  fullName: "Sentetik Yönetici",
  password: PASSWORD,
  passwordAgain: PASSWORD,
};

interface CliResult {
  readonly code: number | null;
  readonly output: string;
}

/** Runs a command exactly as documented for the production container. */
function runScript(
  script: string,
  databaseUrl: string,
  answers: readonly string[],
): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("./node_modules/.bin/tsx", [`src/cli/${script}`], {
      cwd: API_ROOT,
      env: {
        PATH: process.env.PATH,
        NODE_ENV: "production",
        DATABASE_URL: databaseUrl,
      },
    });
    let output = "";
    child.stdout.on("data", (chunk) => (output += String(chunk)));
    child.stderr.on("data", (chunk) => (output += String(chunk)));
    child.stdin.on("error", () => undefined); // CLI may exit before reading all answers
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, output }));
    child.stdin.end(answers.map((answer) => `${answer}\n`).join(""));
  });
}

function runCli(
  databaseUrl: string,
  overrides: Partial<typeof ANSWERS> = {},
): Promise<CliResult> {
  return runScript(
    "create-school-admin.ts",
    databaseUrl,
    Object.values({ ...ANSWERS, ...overrides }),
  );
}

function runRecovery(databaseUrl: string, ...answers: string[]): Promise<CliResult> {
  return runScript("reset-admin-password.ts", databaseUrl, answers);
}

describe("school administrator ops commands (empty PostgreSQL 16 database)", () => {
  const dbName = `farabi_bootstrap_${randomUUID().slice(0, 8)}`;
  const baseUrl = process.env.DATABASE_URL ?? "";
  let databaseUrl = "";
  let maintenance: pg.Pool;
  let pool: pg.Pool;

  async function counts(): Promise<Record<string, number>> {
    const { rows } = await pool.query<Record<string, number>>(
      `SELECT (SELECT count(*)::int FROM schools) AS schools,
              (SELECT count(*)::int FROM users) AS users,
              (SELECT count(*)::int FROM memberships) AS memberships`,
    );
    return rows[0]!;
  }

  function startApp() {
    return buildApp({
      config: loadConfig({
        NODE_ENV: "test",
        DATABASE_URL: databaseUrl,
        JWT_ACCESS_SECRET: "test-jwt-access-secret-minimum-32-characters!!",
        JWT_REFRESH_SECRET: "test-jwt-refresh-secret-minimum-32-characters!!",
        CORS_ORIGINS: "http://localhost:5173",
        API_PORT: "3000",
      }),
      logger: false,
    });
  }

  beforeAll(async () => {
    if (!baseUrl) {
      throw new Error("DATABASE_URL is required for this integration test.");
    }
    maintenance = new pg.Pool({ connectionString: baseUrl, max: 1 });
    await maintenance.query(`CREATE DATABASE ${dbName}`);
    const url = new URL(baseUrl);
    url.pathname = `/${dbName}`;
    databaseUrl = url.toString();
    pool = new pg.Pool({ connectionString: databaseUrl, max: 2 });
    const files = (await readdir(MIGRATIONS_DIR))
      .filter((f) => f.endsWith(".sql"))
      .sort();
    for (const file of files) {
      await pool.query(await readFile(path.join(MIGRATIONS_DIR, file), "utf8"));
    }
  });

  beforeEach(async () => {
    await pool.query("TRUNCATE schools, users CASCADE");
  });

  afterAll(async () => {
    await pool?.end();
    // Not WITH (FORCE): pool.end() returns before its connections have closed, and killing one of
    // them is an uncaught error. A plain DROP waits up to 5 seconds for them.
    await maintenance?.query(`DROP DATABASE IF EXISTS ${dbName}`);
    await maintenance?.end();
  });

  it("creates a school and an admin who can log in with admin rights", async () => {
    const result = await runCli(databaseUrl);
    expect(result.output).toContain("okul.yoneticisi");
    expect(result.code).toBe(0);
    expect(result.output).not.toContain(PASSWORD);

    const app = await startApp();
    try {
      const login = await app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: {
          schoolCode: "SYN-LISE-01",
          username: "okul.yoneticisi",
          password: PASSWORD,
        },
      });
      expect(login.statusCode).toBe(200);
      const body = login.json<{ accessToken: string; user: { role: string } }>();
      expect(body.user.role).toBe("school_admin");
      const ping = await app.inject({
        method: "GET",
        url: "/api/v1/admin/ping",
        headers: { authorization: `Bearer ${body.accessToken}` },
      });
      expect(ping.statusCode).toBe(200);
    } finally {
      await app.close();
    }

    const { rows } = await pool.query(
      "SELECT action, metadata_json FROM audit_logs WHERE action <> 'AUTH_LOGIN'",
    );
    expect(rows).toEqual([
      { action: "SCHOOL_ADMIN_BOOTSTRAPPED", metadata_json: {} },
    ]);
  });

  it("refuses to run when any admin exists, even a deactivated one", async () => {
    expect((await runCli(databaseUrl)).code).toBe(0);
    await pool.query("UPDATE memberships SET is_active = false");

    const second = await runCli(databaseUrl, {
      schoolCode: "SYN-LISE-02",
      username: "ikinci.yonetici",
    });

    expect(second.code).toBe(1);
    expect(second.output).toContain("zaten bir okul yöneticisi");
    expect(await counts()).toEqual({ schools: 1, users: 1, memberships: 1 });
  });

  it("creates only one admin when two runs race", async () => {
    const results = await Promise.all([
      runCli(databaseUrl),
      runCli(databaseUrl, {
        schoolCode: "SYN-LISE-02",
        username: "ikinci.yonetici",
      }),
    ]);

    expect(results.map((r) => r.code).sort()).toEqual([0, 1]);
    expect(await counts()).toEqual({ schools: 1, users: 1, memberships: 1 });
  });

  it.each([
    ["a weak password", { password: "zayif", passwordAgain: "zayif" }],
    ["mismatched passwords", { passwordAgain: "Baska-Parola-2026!" }],
    ["an invalid school code", { schoolCode: "okul kodu" }],
  ])("writes nothing for %s", async (_label, overrides) => {
    const result = await runCli(databaseUrl, overrides);

    expect(result.code).toBe(1);
    expect(result.output).toContain("HATA:");
    expect(await counts()).toEqual({ schools: 0, users: 0, memberships: 0 });
  });

  describe("reset-admin-password", () => {
    const FORGOTTEN = { username: "okul.yoneticisi", password: PASSWORD };

    async function addAccount(username: string, role: string, isActive = true) {
      await pool.query(
        `WITH u AS (
           INSERT INTO users (username, password_hash, full_name)
           VALUES ($1, 'x', 'Sentetik Başkası') RETURNING id
         ) INSERT INTO memberships (school_id, user_id, role, is_active)
           SELECT schools.id, u.id, $2, $3 FROM schools, u`,
        [username, role, isActive],
      );
    }

    it("lets a locked-out administrator back in with a temporary password", async () => {
      expect((await runCli(databaseUrl)).code).toBe(0);
      await addAccount("sentetik.kutuphaneci", "librarian");
      await addAccount("eski.yonetici", "school_admin", false);

      const app = await startApp();
      try {
        const signIn = (credentials: { username: string; password: string }) =>
          app.inject({ method: "POST", url: "/api/v1/auth/login", payload: credentials });
        const open = await signIn(FORGOTTEN);
        expect(open.statusCode).toBe(200);

        const result = await runRecovery(databaseUrl, " Okul.Yoneticisi ");
        expect(result.code, result.output).toBe(0);
        // Whoever forgot the username as well can read it here; only active administrators count.
        expect(result.output).toContain("okul.yoneticisi (SYN-LISE-01)");
        expect(result.output).not.toContain("sentetik.kutuphaneci");
        expect(result.output).not.toContain("eski.yonetici");

        const password = /Geçici parola: (\S+)/.exec(result.output)?.[1] ?? "";
        expect((await signIn(FORGOTTEN)).statusCode).toBe(401);
        expect(
          (await signIn({ username: FORGOTTEN.username, password })).json(),
        ).toMatchObject({ user: { role: "school_admin", mustChangePassword: true } });
        const refresh = await app.inject({
          method: "POST",
          url: "/api/v1/auth/refresh",
          cookies: Object.fromEntries(open.cookies.map((c) => [c.name, c.value])),
        });
        expect(refresh.statusCode).toBe(401);
      } finally {
        await app.close();
      }

      const { rows } = await pool.query(
        `SELECT actor_user_id, metadata_json FROM audit_logs
         WHERE action = 'SCHOOL_ADMIN_RECOVERED'`,
      );
      expect(rows).toEqual([{ actor_user_id: null, metadata_json: {} }]);
    });

    it.each(["sentetik.kutuphaneci", "eski.yonetici", "yok.boyle.biri", ""])(
      "changes nothing for %j, which is no active administrator",
      async (username) => {
        expect((await runCli(databaseUrl)).code).toBe(0);
        await addAccount("sentetik.kutuphaneci", "librarian");
        await addAccount("eski.yonetici", "school_admin", false);
        const state = async () =>
          (
            await pool.query(
              `SELECT username, password_hash, must_change_password, m.is_active
               FROM users u JOIN memberships m ON m.user_id = u.id ORDER BY 1`,
            )
          ).rows;
        const before = await state();

        const result = await runRecovery(databaseUrl, username);

        expect(result.code).toBe(1);
        expect(result.output).toContain("HATA: Bu kullanıcı adıyla etkin bir okul yöneticisi yok.");
        expect(await state()).toEqual(before);
      },
    );

    it("points a fresh installation to the command that creates the administrator", async () => {
      const result = await runRecovery(databaseUrl, "okul.yoneticisi");
      expect(result.code).toBe(1);
      expect(result.output).toContain("create-school-admin.ts");
    });
  });
});
