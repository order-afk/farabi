import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { studentPasswordResetResponseSchema } from "@farabi/shared";
import { buildApp } from "../../app";
import { loadConfig, type ApiConfig } from "../../config";
import {
  auditLogs,
  createDbClient,
  memberships,
  refreshTokens,
  schools,
  students,
  users,
  type FarabiDatabase,
} from "../../db/index";
import { hashPassword } from "../auth/crypto";
import { loginStudentByCard } from "../auth/student-login.test-util";

const TEST_ACCESS_SECRET = "test-jwt-access-secret-minimum-32-characters!!";
const TEST_REFRESH_SECRET = "test-jwt-refresh-secret-minimum-32-characters!!";
const INITIAL_PASSWORD = "FarabiResetInitial2026!";

describe("Student Password Reset & Self-Service Change Password Integration (PostgreSQL 16)", () => {
  let app: FastifyInstance;
  let db: FarabiDatabase;
  let pool: pg.Pool;
  let config: ApiConfig;

  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  let schoolAId: string;
  let schoolBId: string;

  const createdUserIds: string[] = [];

  let librarianTokenA: string;
  let assistantTokenA: string;
  let assistantUserIdA: string;
  let assistantUsernameA: string;
  let studentTokenA: string;
  let adminTokenB: string;

  let existingStudentUsername: string;
  let existingStudentUserId: string;
  let existingStudentId: string;
  let unlinkedStudentId: string;
  let staffLinkedStudentId: string;

  async function loginRaw(username: string, password: string) {
    return app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { username, password },
    });
  }

  beforeAll(async () => {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (!databaseUrl) {
      throw new Error(
        "DATABASE_URL is required to run PostgreSQL 16 API integration tests.",
      );
    }

    config = loadConfig({
      NODE_ENV: "test",
      DATABASE_URL: databaseUrl,
      JWT_ACCESS_SECRET: TEST_ACCESS_SECRET,
      JWT_REFRESH_SECRET: TEST_REFRESH_SECRET,
      CORS_ORIGINS: "http://localhost:5173,http://127.0.0.1:5173",
      API_PORT: "3000",
      AUTH_RATE_LIMIT_MAX: "200",
      AUTH_RATE_LIMIT_WINDOW_MS: "60000",
    });

    const client = createDbClient(config.databaseUrl);
    db = client.db;
    pool = client.pool;

    app = await buildApp({ config, db, pool, logger: false });
    await app.ready();

    const passwordHash = await hashPassword(INITIAL_PASSWORD);

    const [schoolA] = await db
      .insert(schools)
      .values({
        code: `PWD-A-${suffix}`,
        name: `Sentetik Parola Okulu A ${suffix}`,
        city: "Düzce",
        district: "Merkez",
      })
      .returning({ id: schools.id });
    schoolAId = schoolA!.id;

    const [schoolB] = await db
      .insert(schools)
      .values({
        code: `PWD-B-${suffix}`,
        name: `Sentetik Parola Okulu B ${suffix}`,
        city: "Düzce",
        district: "Kaynaşlı",
      })
      .returning({ id: schools.id });
    schoolBId = schoolB!.id;

    async function createUser(
      schoolId: string,
      role: "school_admin" | "librarian" | "student_assistant" | "student",
      label: string,
    ): Promise<{ id: string; username: string }> {
      const username = `pwd.${label}.${suffix}`;
      const [user] = await db
        .insert(users)
        .values({
          username,
          passwordHash,
          fullName: `Sentetik ${label}`,
          isActive: true,
        })
        .returning({ id: users.id });
      createdUserIds.push(user!.id);

      await db.insert(memberships).values({
        schoolId,
        userId: user!.id,
        role,
        isActive: true,
      });

      return { id: user!.id, username };
    }

    const libUserA = await createUser(schoolAId, "librarian", "lib-a");
    const astUserA = await createUser(schoolAId, "student_assistant", "ast-a");
    const stuUserA = await createUser(schoolAId, "student", "stu-a");
    const adminUserB = await createUser(schoolBId, "school_admin", "admin-b");

    assistantUserIdA = astUserA.id;
    assistantUsernameA = astUserA.username;
    existingStudentUserId = stuUserA.id;
    existingStudentUsername = stuUserA.username;

    librarianTokenA = (
      await loginRaw(libUserA.username, INITIAL_PASSWORD)
    ).json<{ accessToken: string }>().accessToken;
    assistantTokenA = (
      await loginRaw(astUserA.username, INITIAL_PASSWORD)
    ).json<{ accessToken: string }>().accessToken;
    adminTokenB = (
      await loginRaw(adminUserB.username, INITIAL_PASSWORD)
    ).json<{ accessToken: string }>().accessToken;

    const [linkedStudent] = await db
      .insert(students)
      .values({
        schoolId: schoolAId,
        userId: stuUserA.id,
        schoolNumber: "PWD-1001",
        firstName: "Bagli",
        lastName: "Ogrenci",
        grade: "10",
        section: "A",
        isActive: true,
      })
      .returning({ id: students.id });
    existingStudentId = linkedStudent!.id;

    const stuCardLogin = await loginStudentByCard(app, db, {
      schoolId: schoolAId,
      studentId: existingStudentId,
    });
    expect(stuCardLogin.res.statusCode).toBe(200);
    studentTokenA = stuCardLogin.accessToken;

    const [unlinkedStudent] = await db
      .insert(students)
      .values({
        schoolId: schoolAId,
        userId: null,
        schoolNumber: "PWD-1002",
        firstName: "Yeni",
        lastName: "Ogrenci",
        grade: "9",
        section: "B",
        isActive: true,
      })
      .returning({ id: students.id });
    unlinkedStudentId = unlinkedStudent!.id;

    const [staffLinkedStudent] = await db
      .insert(students)
      .values({
        schoolId: schoolAId,
        userId: astUserA.id,
        schoolNumber: "PWD-1003",
        firstName: "Gorevli",
        lastName: "Ogrenci",
        grade: "11",
        section: "C",
        isActive: true,
      })
      .returning({ id: students.id });
    staffLinkedStudentId = staffLinkedStudent!.id;
  });

  afterAll(async () => {
    const testSchoolIds = [schoolAId, schoolBId].filter(Boolean);
    if (testSchoolIds.length > 0) {
      await db.delete(auditLogs).where(inArray(auditLogs.schoolId, testSchoolIds));

      // Collect any dynamically provisioned student users in test schools
      const provisionedStudents = await db
        .select({ userId: students.userId })
        .from(students)
        .where(inArray(students.schoolId, testSchoolIds));
      for (const row of provisionedStudents) {
        if (row.userId && !createdUserIds.includes(row.userId)) {
          createdUserIds.push(row.userId);
        }
      }

      await db.delete(students).where(inArray(students.schoolId, testSchoolIds));
      await db
        .delete(refreshTokens)
        .where(inArray(refreshTokens.schoolId, testSchoolIds));
      await db
        .delete(memberships)
        .where(inArray(memberships.schoolId, testSchoolIds));
      await db.delete(schools).where(inArray(schools.id, testSchoolIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await app?.close();
    await pool?.end();
  });

  it("rejects unauthorized roles, cross-tenant resets, and non-student target accounts", async () => {
    for (const token of [assistantTokenA, studentTokenA]) {
      const res = await app.inject({
        method: "POST",
        url: `/api/v1/students/${existingStudentId}/reset-password`,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.statusCode).toBe(403);
    }

    // Cross-tenant admin cannot reset School A student
    const crossTenantRes = await app.inject({
      method: "POST",
      url: `/api/v1/students/${existingStudentId}/reset-password`,
      headers: { authorization: `Bearer ${adminTokenB}` },
    });
    expect(crossTenantRes.statusCode).toBe(404);

    // Refuses to reset a user who holds a student_assistant role
    const staffTargetRes = await app.inject({
      method: "POST",
      url: `/api/v1/students/${staffLinkedStudentId}/reset-password`,
      headers: { authorization: `Bearer ${librarianTokenA}` },
    });
    expect(staffTargetRes.statusCode).toBe(403);
  });

  it("provisions an account for an unlinked student, returns no-store response, and refuses password login for student role", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/v1/students/${unlinkedStudentId}/reset-password`,
      headers: { authorization: `Bearer ${librarianTokenA}` },
    });

    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");

    const parsed = studentPasswordResetResponseSchema.parse(res.json());
    expect(parsed.createdAccount).toBe(true);
    expect(parsed.studentId).toBe(unlinkedStudentId);

    // Student role uses 6-digit card-code login only; password login is rejected with generic 401
    const loginRes = await loginRaw(parsed.username, parsed.temporaryPassword);
    expect(loginRes.statusCode).toBe(401);
    expect(loginRes.json()).toMatchObject({
      error: { code: "INVALID_CREDENTIALS" },
    });

    // Audit log contains zero password, username, or student PII
    const [latestAudit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.schoolId, schoolAId),
          eq(auditLogs.action, "student.password_reset"),
          eq(auditLogs.entityId, unlinkedStudentId),
        ),
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(1);

    expect(latestAudit).toBeDefined();
    expect(latestAudit!.metadataJson).toEqual({ createdAccount: true });
    const metaStr = JSON.stringify(latestAudit!.metadataJson);
    expect(metaStr).not.toContain(parsed.temporaryPassword);
    expect(metaStr).not.toContain(parsed.username);
  });

  it("revokes active student sessions on reset, blocks student change-password with 403, and allows student_assistant change-password", async () => {
    // Ensure student has at least one active refresh token before reset
    const activeBefore = await db
      .select({ id: refreshTokens.id })
      .from(refreshTokens)
      .where(
        and(
          eq(refreshTokens.userId, existingStudentUserId),
          isNull(refreshTokens.revokedAt),
        ),
      );
    expect(activeBefore.length).toBeGreaterThan(0);

    // Student role cannot call self-service change-password (403)
    const studentChangeRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/change-password",
      headers: { authorization: `Bearer ${studentTokenA}` },
      payload: {
        currentPassword: INITIAL_PASSWORD,
        newPassword: "NewStrongPassword2026!",
      },
    });
    expect(studentChangeRes.statusCode).toBe(403);

    const resetRes = await app.inject({
      method: "POST",
      url: `/api/v1/students/${existingStudentId}/reset-password`,
      headers: { authorization: `Bearer ${librarianTokenA}` },
    });
    expect(resetRes.statusCode).toBe(200);
    expect(resetRes.headers["cache-control"]).toBe("no-store");

    const resetData = studentPasswordResetResponseSchema.parse(resetRes.json());
    expect(resetData.createdAccount).toBe(false);
    expect(resetData.username).toBe(existingStudentUsername);

    // Active refresh tokens must be revoked
    const activeAfter = await db
      .select({ id: refreshTokens.id })
      .from(refreshTokens)
      .where(
        and(
          eq(refreshTokens.userId, existingStudentUserId),
          isNull(refreshTokens.revokedAt),
        ),
      );
    expect(activeAfter.length).toBe(0);

    // Student password login remains refused even with the temporary password
    const tempLoginRes = await loginRaw(
      existingStudentUsername,
      resetData.temporaryPassword,
    );
    expect(tempLoginRes.statusCode).toBe(401);

    // Self-service change-password still works for student_assistant
    const wrongCurrentRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/change-password",
      headers: { authorization: `Bearer ${assistantTokenA}` },
      payload: {
        currentPassword: "WrongPassword1!",
        newPassword: "NewStrongPassword2026!",
      },
    });
    expect(wrongCurrentRes.statusCode).toBe(400);

    const chosenPassword = "NewStrongPassword2026!";
    const changeRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/change-password",
      headers: { authorization: `Bearer ${assistantTokenA}` },
      payload: {
        currentPassword: INITIAL_PASSWORD,
        newPassword: chosenPassword,
      },
    });
    expect(changeRes.statusCode).toBe(200);
    expect(changeRes.headers["cache-control"]).toBe("no-store");

    expect((await loginRaw(assistantUsernameA, INITIAL_PASSWORD)).statusCode).toBe(
      401,
    );
    expect((await loginRaw(assistantUsernameA, chosenPassword)).statusCode).toBe(
      200,
    );

    const [changeAudit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.schoolId, schoolAId),
          eq(auditLogs.action, "auth.password_changed"),
          eq(auditLogs.actorUserId, assistantUserIdA),
        ),
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(1);
    expect(changeAudit).toBeDefined();
    expect(JSON.stringify(changeAudit!.metadataJson)).not.toContain(
      chosenPassword,
    );
  });
});
