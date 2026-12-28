import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { buildApp } from "../../app";
import { loadConfig } from "../../config";
import {
  auditLogs,
  createDbClient,
  memberships,
  refreshTokens,
  schools,
  users,
  type FarabiDatabase,
} from "../../db/index";
import { hashPassword } from "./crypto";

const INITIAL_PASSWORD = "FarabiInitial2026!";
const CHOSEN_PASSWORD = "NewStrongPassword2026!";

/** Students have no password to change: see student-card-login.integration.test.ts. */
describe("POST /api/v1/auth/change-password (PostgreSQL 16)", () => {
  let app: FastifyInstance;
  let db: FarabiDatabase;
  let pool: pg.Pool;
  let schoolId: string;
  let userId: string;

  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const username = `pwd.assistant.${suffix}`;

  const login = (password: string) =>
    app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { username, password },
    });

  beforeAll(async () => {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (!databaseUrl) {
      throw new Error(
        "DATABASE_URL is required to run PostgreSQL 16 API integration tests.",
      );
    }
    const config = loadConfig({
      NODE_ENV: "test",
      DATABASE_URL: databaseUrl,
      JWT_ACCESS_SECRET: "test-jwt-access-secret-minimum-32-characters!!",
      JWT_REFRESH_SECRET: "test-jwt-refresh-secret-minimum-32-characters!!",
      CORS_ORIGINS: "http://localhost:5173",
      API_PORT: "3000",
      AUTH_RATE_LIMIT_MAX: "200",
      AUTH_RATE_LIMIT_WINDOW_MS: "60000",
    });
    ({ db, pool } = createDbClient(config.databaseUrl));
    app = await buildApp({ config, db, pool, logger: false });
    await app.ready();

    const [school] = await db
      .insert(schools)
      .values({
        code: `PWD-${suffix}`,
        name: `Sentetik Parola Okulu ${suffix}`,
        city: "Düzce",
        district: "Merkez",
      })
      .returning({ id: schools.id });
    schoolId = school!.id;
    const [user] = await db
      .insert(users)
      .values({
        username,
        passwordHash: await hashPassword(INITIAL_PASSWORD),
        fullName: "Sentetik Görevli",
      })
      .returning({ id: users.id });
    userId = user!.id;
    await db
      .insert(memberships)
      .values({ schoolId, userId, role: "student_assistant" });
  });

  afterAll(async () => {
    if (schoolId) {
      await db.delete(auditLogs).where(eq(auditLogs.schoolId, schoolId));
      await db.delete(refreshTokens).where(eq(refreshTokens.schoolId, schoolId));
      await db.delete(memberships).where(eq(memberships.schoolId, schoolId));
      await db.delete(schools).where(eq(schools.id, schoolId));
    }
    if (userId) {
      await db.delete(users).where(eq(users.id, userId));
    }
    await app?.close();
    await pool?.end();
  });

  it("changes a student assistant's own password and records it without the password", async () => {
    const { accessToken } = (await login(INITIAL_PASSWORD)).json<{
      accessToken: string;
    }>();
    const change = (currentPassword: string) =>
      app.inject({
        method: "POST",
        url: "/api/v1/auth/change-password",
        headers: { authorization: `Bearer ${accessToken}` },
        payload: { currentPassword, newPassword: CHOSEN_PASSWORD },
      });

    expect((await change("WrongPassword1!")).statusCode).toBe(400);
    const changed = await change(INITIAL_PASSWORD);
    expect(changed.statusCode).toBe(200);
    expect(changed.headers["cache-control"]).toBe("no-store");

    expect((await login(INITIAL_PASSWORD)).statusCode).toBe(401);
    expect((await login(CHOSEN_PASSWORD)).statusCode).toBe(200);

    const audits = await db
      .select({ metadataJson: auditLogs.metadataJson })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.schoolId, schoolId),
          eq(auditLogs.action, "auth.password_changed"),
          eq(auditLogs.actorUserId, userId),
        ),
      );
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits)).not.toContain(CHOSEN_PASSWORD);
  });
});
