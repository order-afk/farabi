import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { buildApp } from "../../app";
import { loadConfig, type ApiConfig } from "../../config";
import {
  auditLogs,
  catalogRecords,
  copies,
  createDbClient,
  libraryUnits,
  loans,
  memberships,
  refreshTokens,
  reservations,
  schoolMaterials,
  schools,
  students,
  users,
  type FarabiDatabase,
} from "../../db/index";
import {
  hashPassword,
  hashStudentCardCode,
  signAccessToken,
} from "./crypto";
import { REFRESH_COOKIE_NAME } from "./routes";

const TEST_ACCESS_SECRET = "test-jwt-access-secret-minimum-32-characters!!";
const TEST_REFRESH_SECRET = "test-jwt-refresh-secret-minimum-32-characters!!";
const STAFF_PASSWORD = "FarabiStaffTest2026!";

function extractRefreshCookie(
  setCookieHeader: string | string[] | undefined,
): string {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const target = list.find((h) => h.startsWith(`${REFRESH_COOKIE_NAME}=`));
  if (!target) {
    throw new Error(`Missing ${REFRESH_COOKIE_NAME} cookie`);
  }
  const first = target.split(";")[0] ?? "";
  return decodeURIComponent(first.slice(first.indexOf("=") + 1));
}

describe("Student card-code login, reprint revocation & read-only portal (PostgreSQL 16)", () => {
  let app: FastifyInstance;
  let db: FarabiDatabase;
  let pool: pg.Pool;
  let config: ApiConfig;

  const suffix = randomUUID().slice(0, 8);
  const schoolACode = `SCL-A-${suffix}`.toUpperCase();
  const schoolBCode = `SCL-B-${suffix}`.toUpperCase();

  let schoolAId: string;
  let schoolBId: string;
  let librarianTokenA: string;
  let teacherUserId: string;
  let assistantUserId: string;
  let librarianUserId: string;
  let privilegedStudentUserId: string;
  let linkedStudentId: string;
  let unlinkedStudentId: string;
  let unissuedStudentId: string;
  let inactiveStudentId: string;
  let schoolBStudentId: string;
  let privilegedLinkedStudentId: string;
  let unitAId: string;
  let materialAId: string;
  let copyAId: string;
  let activeLoanId: string;
  let reservationId: string;
  const createdUserIds: string[] = [];

  const linkedSchoolNumber = `LNK-${suffix}`;
  const unlinkedSchoolNumber = `UNL-${suffix}`;
  const unissuedSchoolNumber = `UNI-${suffix}`;
  const inactiveSchoolNumber = `INA-${suffix}`;
  const schoolBSchoolNumber = `SCB-${suffix}`;
  const privSchoolNumber = `PRV-${suffix}`;
  const validCardCode = "246810";
  const schoolBCardCode = "135790";

  beforeAll(async () => {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (!databaseUrl) {
      throw new Error("DATABASE_URL is required.");
    }

    config = loadConfig({
      NODE_ENV: "test",
      DATABASE_URL: databaseUrl,
      JWT_ACCESS_SECRET: TEST_ACCESS_SECRET,
      JWT_REFRESH_SECRET: TEST_REFRESH_SECRET,
      CORS_ORIGINS: "http://localhost:5173",
      API_PORT: "3000",
      AUTH_RATE_LIMIT_MAX: "200",
      AUTH_RATE_LIMIT_WINDOW_MS: "60000",
      BOOK_METADATA_ONLINE: "false",
    });

    const client = createDbClient(config.databaseUrl);
    db = client.db;
    pool = client.pool;
    app = await buildApp({ config, db, pool, logger: false });
    await app.ready();

    const passwordHash = await hashPassword(STAFF_PASSWORD);
    const cardCodeHash = await hashStudentCardCode(validCardCode);
    const schoolBCardCodeHash = await hashStudentCardCode(schoolBCardCode);
    const issuedAt = new Date();

    const [schoolA] = await db
      .insert(schools)
      .values({
        code: schoolACode,
        name: `Sentetik Kart Okulu A ${suffix}`,
        city: "Düzce",
        district: "Merkez",
      })
      .returning({ id: schools.id });
    schoolAId = schoolA!.id;

    const [schoolB] = await db
      .insert(schools)
      .values({
        code: schoolBCode,
        name: `Sentetik Kart Okulu B ${suffix}`,
        city: "Düzce",
        district: "Merkez",
      })
      .returning({ id: schools.id });
    schoolBId = schoolB!.id;

    const [unitA] = await db
      .insert(libraryUnits)
      .values({
        schoolId: schoolAId,
        name: "Ana Kütüphane",
        unitType: "main",
      })
      .returning({ id: libraryUnits.id });
    unitAId = unitA!.id;

    // Staff / teacher / assistant accounts
    const makeUser = async (
      username: string,
      role: "librarian" | "teacher" | "student_assistant" | "student",
      targetSchoolId = schoolAId,
    ) => {
      const [u] = await db
        .insert(users)
        .values({
          username,
          passwordHash,
          fullName: `Sentetik ${role}`,
          mustChangePassword: role === "student",
        })
        .returning({ id: users.id });
      createdUserIds.push(u!.id);
      await db.insert(memberships).values({
        schoolId: targetSchoolId,
        userId: u!.id,
        role,
      });
      return u!.id;
    };

    librarianUserId = await makeUser(`scl.lib.${suffix}`, "librarian");
    teacherUserId = await makeUser(`scl.tch.${suffix}`, "teacher");
    assistantUserId = await makeUser(`scl.ast.${suffix}`, "student_assistant");
    privilegedStudentUserId = await makeUser(`scl.prv.${suffix}`, "librarian");
    const linkedStudentUserId = await makeUser(`scl.stu.${suffix}`, "student");

    // Students
    const [linked] = await db
      .insert(students)
      .values({
        schoolId: schoolAId,
        userId: linkedStudentUserId,
        schoolNumber: linkedSchoolNumber,
        firstName: "Sentetik",
        lastName: "Bagli",
        grade: "9",
        section: "A",
        isActive: true,
        cardCodeHash,
        cardCodeIssuedAt: issuedAt,
      })
      .returning({ id: students.id });
    linkedStudentId = linked!.id;

    const [unlinked] = await db
      .insert(students)
      .values({
        schoolId: schoolAId,
        userId: null,
        schoolNumber: unlinkedSchoolNumber,
        firstName: "Sentetik",
        lastName: "Bagisiz",
        grade: "10",
        section: "B",
        isActive: true,
        cardCodeHash,
        cardCodeIssuedAt: issuedAt,
      })
      .returning({ id: students.id });
    unlinkedStudentId = unlinked!.id;

    const [unissued] = await db
      .insert(students)
      .values({
        schoolId: schoolAId,
        userId: null,
        schoolNumber: unissuedSchoolNumber,
        firstName: "Sentetik",
        lastName: "Kartsiz",
        grade: "10",
        section: "A",
        isActive: true,
        cardCodeHash: null,
        cardCodeIssuedAt: null,
      })
      .returning({ id: students.id });
    unissuedStudentId = unissued!.id;

    const [inactive] = await db
      .insert(students)
      .values({
        schoolId: schoolAId,
        userId: null,
        schoolNumber: inactiveSchoolNumber,
        firstName: "Sentetik",
        lastName: "Pasif",
        grade: "11",
        section: "C",
        isActive: false,
        cardCodeHash,
        cardCodeIssuedAt: issuedAt,
      })
      .returning({ id: students.id });
    inactiveStudentId = inactive!.id;

    const [schoolBStudent] = await db
      .insert(students)
      .values({
        schoolId: schoolBId,
        userId: null,
        schoolNumber: schoolBSchoolNumber,
        firstName: "Sentetik",
        lastName: "OkulB",
        grade: "9",
        section: "B",
        isActive: true,
        cardCodeHash: schoolBCardCodeHash,
        cardCodeIssuedAt: issuedAt,
      })
      .returning({ id: students.id });
    schoolBStudentId = schoolBStudent!.id;

    const [privStudent] = await db
      .insert(students)
      .values({
        schoolId: schoolAId,
        userId: privilegedStudentUserId,
        schoolNumber: privSchoolNumber,
        firstName: "Sentetik",
        lastName: "Yetkili",
        grade: "12",
        section: "A",
        isActive: true,
        cardCodeHash,
        cardCodeIssuedAt: issuedAt,
      })
      .returning({ id: students.id });
    privilegedLinkedStudentId = privStudent!.id;

    // Catalog material, copy, active loan and reservation for read-only/write RBAC tests
    const [catalog] = await db
      .insert(catalogRecords)
      .values({
        title: `Sentetik Kart Kitabı ${suffix}`,
        author: "Sentetik Yazar",
        isbn: "9789750800016",
        deweyCode: "813",
        materialType: "book",
      })
      .returning({ id: catalogRecords.id });
    const [material] = await db
      .insert(schoolMaterials)
      .values({
        schoolId: schoolAId,
        catalogRecordId: catalog!.id,
        isLoanable: true,
      })
      .returning({ id: schoolMaterials.id });
    materialAId = material!.id;

    const [copy] = await db
      .insert(copies)
      .values({
        schoolId: schoolAId,
        schoolMaterialId: materialAId,
        unitId: unitAId,
        assetNumber: `SCL${suffix.toUpperCase()}`,
        loanStatus: "loaned",
        condition: "good",
      })
      .returning({ id: copies.id });
    copyAId = copy!.id;

    const dueAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const [loan] = await db
      .insert(loans)
      .values({
        schoolId: schoolAId,
        copyId: copyAId,
        studentId: linkedStudentId,
        checkedOutBy: librarianUserId,
        academicYear: "2026-2027",
        dueAt,
      })
      .returning({ id: loans.id });
    activeLoanId = loan!.id;

    const [resv] = await db
      .insert(reservations)
      .values({
        schoolId: schoolAId,
        schoolMaterialId: materialAId,
        studentId: linkedStudentId,
        queuePosition: 1,
        status: "waiting",
      })
      .returning({ id: reservations.id });
    reservationId = resv!.id;

    const libLogin = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: {
        username: `scl.lib.${suffix}`,
        password: STAFF_PASSWORD,
        loginScope: "staff",
      },
    });
    expect(libLogin.statusCode).toBe(200);
    librarianTokenA = libLogin.json<{ accessToken: string }>().accessToken;
  });

  afterAll(async () => {
    try {
      await app.close();
      // Collect any lazily provisioned student users
      const linkedRows = await db
        .select({ userId: students.userId })
        .from(students)
        .where(inArray(students.schoolId, [schoolAId, schoolBId]));
      for (const r of linkedRows) {
        if (r.userId && !createdUserIds.includes(r.userId)) {
          createdUserIds.push(r.userId);
        }
      }

      await db
        .delete(auditLogs)
        .where(inArray(auditLogs.schoolId, [schoolAId, schoolBId]));
      await db
        .delete(reservations)
        .where(eq(reservations.schoolId, schoolAId));
      await db.delete(loans).where(eq(loans.schoolId, schoolAId));
      await db.delete(copies).where(eq(copies.schoolId, schoolAId));
      await db
        .delete(schoolMaterials)
        .where(eq(schoolMaterials.schoolId, schoolAId));
      await db
        .delete(refreshTokens)
        .where(inArray(refreshTokens.schoolId, [schoolAId, schoolBId]));
      await db
        .delete(students)
        .where(inArray(students.schoolId, [schoolAId, schoolBId]));
      await db
        .delete(memberships)
        .where(inArray(memberships.schoolId, [schoolAId, schoolBId]));
      if (createdUserIds.length > 0) {
        await db.delete(users).where(inArray(users.id, createdUserIds));
      }
      await db.delete(libraryUnits).where(eq(libraryUnits.schoolId, schoolAId));
      await db
        .delete(schools)
        .where(inArray(schools.id, [schoolAId, schoolBId]));
      // Leave unused IDs referenced to satisfy no-unused-vars
      expect([
        unlinkedStudentId,
        unissuedStudentId,
        inactiveStudentId,
        schoolBStudentId,
        privilegedLinkedStudentId,
        teacherUserId,
        assistantUserId,
      ]).toBeDefined();
    } finally {
      await pool.end();
    }
  });

  it("lists public schools and requires schoolCode when >1 school exists", async () => {
    const schoolsRes = await app.inject({
      method: "GET",
      url: "/api/v1/auth/schools",
    });
    expect(schoolsRes.statusCode).toBe(200);
    const body = schoolsRes.json<{
      schools: Array<{ code: string; name: string }>;
    }>();
    expect(body.schools.some((s) => s.code === schoolACode)).toBe(true);
    expect(body.schools.some((s) => s.code === schoolBCode)).toBe(true);

    const omittedSchoolRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/student-card-login",
      payload: {
        schoolNumber: linkedSchoolNumber,
        cardCode: validCardCode,
      },
    });
    expect(omittedSchoolRes.statusCode).toBe(400);
    expect(omittedSchoolRes.json<{ error: { code: string } }>().error.code).toBe(
      "SCHOOL_CODE_REQUIRED",
    );
  });

  it("returns generic 401 for wrong code, unissued card, inactive student, wrong school, and privileged linked user", async () => {
    const cases = [
      { schoolCode: schoolACode, schoolNumber: linkedSchoolNumber, cardCode: "000000" },
      { schoolCode: schoolACode, schoolNumber: unissuedSchoolNumber, cardCode: validCardCode },
      { schoolCode: schoolACode, schoolNumber: inactiveSchoolNumber, cardCode: validCardCode },
      { schoolCode: schoolACode, schoolNumber: "YOK-9999", cardCode: validCardCode },
      { schoolCode: schoolBCode, schoolNumber: linkedSchoolNumber, cardCode: validCardCode },
      { schoolCode: schoolACode, schoolNumber: privSchoolNumber, cardCode: validCardCode },
    ];

    const messages = new Set<string>();
    for (const payload of cases) {
      const res = await app.inject({
        method: "POST",
        url: "/api/v1/auth/student-card-login",
        payload,
      });
      expect(res.statusCode).toBe(401);
      const json = res.json<{ error: { code: string; message: string } }>();
      expect(json.error.code).toBe("INVALID_CREDENTIALS");
      messages.add(json.error.message);
    }
    expect(messages.size).toBe(1);
  });

  it("safely provisions a user + student membership on concurrent first card logins", async () => {
    const [r1, r2] = await Promise.all([
      app.inject({
        method: "POST",
        url: "/api/v1/auth/student-card-login",
        payload: {
          schoolCode: schoolACode,
          schoolNumber: unlinkedSchoolNumber,
          cardCode: validCardCode,
        },
      }),
      app.inject({
        method: "POST",
        url: "/api/v1/auth/student-card-login",
        payload: {
          schoolCode: schoolACode,
          schoolNumber: unlinkedSchoolNumber,
          cardCode: validCardCode,
        },
      }),
    ]);

    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(200);
    const u1 = r1.json<{ user: { id: string; role: string; mustChangePassword: boolean } }>().user;
    const u2 = r2.json<{ user: { id: string; role: string; mustChangePassword: boolean } }>().user;
    expect(u1.id).toBe(u2.id);
    expect(u1.role).toBe("student");
    expect(u1.mustChangePassword).toBe(false);
  });

  it("rejects student on password login and enforces loginScope boundaries", async () => {
    const studentPwd = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: {
        username: `scl.stu.${suffix}`,
        password: STAFF_PASSWORD,
      },
    });
    expect(studentPwd.statusCode).toBe(401);

    // Teacher allowed on teacher scope, rejected on staff scope
    const teacherOk = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: {
        username: `scl.tch.${suffix}`,
        password: STAFF_PASSWORD,
        loginScope: "teacher",
      },
    });
    expect(teacherOk.statusCode).toBe(200);

    const teacherWrongScope = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: {
        username: `scl.tch.${suffix}`,
        password: STAFF_PASSWORD,
        loginScope: "staff",
      },
    });
    expect(teacherWrongScope.statusCode).toBe(401);

    // Student assistant allowed on staff scope, rejected on teacher scope
    const assistantOk = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: {
        username: `scl.ast.${suffix}`,
        password: STAFF_PASSWORD,
        loginScope: "staff",
      },
    });
    expect(assistantOk.statusCode).toBe(200);

    const assistantWrongScope = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: {
        username: `scl.ast.${suffix}`,
        password: STAFF_PASSWORD,
        loginScope: "teacher",
      },
    });
    expect(assistantWrongScope.statusCode).toBe(401);
  });

  it("rejects student access tokens missing cardCodeIssuedAt and enforces immediate revocation on reprint", async () => {
    const loginRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/student-card-login",
      payload: {
        schoolCode: schoolACode,
        schoolNumber: linkedSchoolNumber,
        cardCode: validCardCode,
      },
    });
    expect(loginRes.statusCode).toBe(200);
    const { accessToken, user } = loginRes.json<{
      accessToken: string;
      user: { id: string; mustChangePassword: boolean };
    }>();
    const refreshCookie = extractRefreshCookie(loginRes.headers["set-cookie"]);
    expect(user.mustChangePassword).toBe(false);

    // Token missing cardCodeIssuedAt must be rejected with 401
    const tokenWithoutClaim = await signAccessToken(
      { userId: user.id, schoolId: schoolAId, role: "student" },
      TEST_ACCESS_SECRET,
    );
    const missingClaimRes = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${tokenWithoutClaim}` },
    });
    expect(missingClaimRes.statusCode).toBe(401);

    // Valid token works before reprint
    const meBefore = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(meBefore.statusCode).toBe(200);

    // Reprint rotates card code and revokes active sessions
    const reprintRes = await app.inject({
      method: "POST",
      url: "/api/v1/students/cards/issue-pdf",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        mode: "selected",
        studentIds: [linkedStudentId],
        confirmReprint: true,
      },
    });
    expect(reprintRes.statusCode).toBe(200);

    // Old access token invalidated immediately
    const meAfter = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(meAfter.statusCode).toBe(401);

    // Old refresh cookie invalidated immediately
    const refreshAfter = await app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      cookies: { [REFRESH_COOKIE_NAME]: refreshCookie },
    });
    expect(refreshAfter.statusCode).toBe(401);

    // Old 6-digit code fails login
    const oldCodeLogin = await app.inject({
      method: "POST",
      url: "/api/v1/auth/student-card-login",
      payload: {
        schoolCode: schoolACode,
        schoolNumber: linkedSchoolNumber,
        cardCode: validCardCode,
      },
    });
    expect(oldCodeLogin.statusCode).toBe(401);

    // Re-set known card code for read-only/write RBAC test below
    await db
      .update(students)
      .set({
        cardCodeHash: await hashStudentCardCode(validCardCode),
        cardCodeIssuedAt: new Date(Date.now() + 1000),
      })
      .where(eq(students.id, linkedStudentId));
  });

  it("enforces read-only student portal API matrix (200 reads, 403 writes)", async () => {
    const loginRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/student-card-login",
      payload: {
        schoolCode: schoolACode,
        schoolNumber: linkedSchoolNumber,
        cardCode: validCardCode,
      },
    });
    expect(loginRes.statusCode).toBe(200);
    const token = loginRes.json<{ accessToken: string }>().accessToken;
    const authHeaders = { authorization: `Bearer ${token}` };

    // Allowed reads -> 200
    for (const url of [
      "/api/v1/auth/me",
      "/api/v1/circulation/loans?status=returned",
      "/api/v1/circulation/loans?status=active",
      "/api/v1/reservations",
      "/api/v1/reading/discover",
    ]) {
      const res = await app.inject({ method: "GET", url, headers: authHeaders });
      expect(res.statusCode, `GET ${url}`).toBe(200);
    }

    // Blocked writes -> 403
    const dummyId = "11111111-1111-4111-8111-111111111111";
    const blocked: Array<{
      method: "POST" | "PATCH" | "PUT" | "DELETE";
      url: string;
      payload?: object;
    }> = [
      {
        method: "POST",
        url: "/api/v1/auth/change-password",
        payload: { currentPassword: "OldPassword1!", newPassword: "NewPassword2!" },
      },
      {
        method: "POST",
        url: "/api/v1/reservations",
        payload: { schoolMaterialId: materialAId },
      },
      { method: "DELETE", url: `/api/v1/reservations/${reservationId}` },
      { method: "POST", url: `/api/v1/circulation/loans/${activeLoanId}/renew`, payload: {} },
      {
        method: "POST",
        url: "/api/v1/reading/entries",
        payload: { customTitle: "Yasak Kitap", customIsbn: "9789750800016" },
      },
      { method: "PATCH", url: `/api/v1/reading/entries/${dummyId}`, payload: { currentPage: 5 } },
      { method: "DELETE", url: `/api/v1/reading/entries/${dummyId}` },
      {
        method: "POST",
        url: `/api/v1/reading/entries/${dummyId}/journals`,
        payload: { entryType: "note", content: "Yasak not" },
      },
      { method: "DELETE", url: `/api/v1/reading/journals/${dummyId}` },
      { method: "PUT", url: "/api/v1/reading/goals/2026", payload: { targetBooks: 10 } },
      { method: "POST", url: "/api/v1/reading/isbn-lookup", payload: { isbn: "9789750800016" } },
      { method: "PATCH", url: "/api/v1/reading/social/opt-in", payload: { socialOptIn: true } },
      { method: "POST", url: `/api/v1/reading/social/follow/${dummyId}` },
      { method: "DELETE", url: `/api/v1/reading/social/follow/${dummyId}` },
    ];

    for (const reqSpec of blocked) {
      const res = await app.inject({
        method: reqSpec.method,
        url: reqSpec.url,
        headers: authHeaders,
        ...(reqSpec.payload ? { payload: reqSpec.payload } : {}),
      });
      expect(res.statusCode, `${reqSpec.method} ${reqSpec.url}`).toBe(403);
    }
  });

  it("throttles repeated failed student card login attempts with 429", async () => {
    const throttledApp = await buildApp({ config, db, pool, logger: false });
    await throttledApp.ready();
    try {
      const targetSchoolNumber = `THR-${suffix}`;
      for (let i = 0; i < 5; i += 1) {
        const res = await throttledApp.inject({
          method: "POST",
          url: "/api/v1/auth/student-card-login",
          payload: {
            schoolCode: schoolACode,
            schoolNumber: targetSchoolNumber,
            cardCode: "111111",
          },
        });
        expect(res.statusCode).toBe(401);
      }
      const blocked = await throttledApp.inject({
        method: "POST",
        url: "/api/v1/auth/student-card-login",
        payload: {
          schoolCode: schoolACode,
          schoolNumber: targetSchoolNumber,
          cardCode: "111111",
        },
      });
      expect(blocked.statusCode).toBe(429);
      expect(blocked.headers["retry-after"]).toBeDefined();
    } finally {
      await throttledApp.close();
    }
  });
});
