import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import type { BarcodeLookupResponse, IssuedCardResponse } from "@farabi/shared";
import { buildApp } from "../../app";
import { loadConfig } from "../../config";
import {
  auditLogs,
  createDbClient,
  libraryCards,
  memberships,
  refreshTokens,
  schools,
  students,
  users,
  type FarabiDatabase,
} from "../../db/index";
import { hashPassword } from "../auth/crypto";
import { REFRESH_COOKIE_NAME } from "../auth/routes";
import {
  TEST_STUDENT_CARD_CODE,
  loginStudentByCard,
} from "../auth/student-login.test-util";

const PASSWORD = "FarabiCardValidity2026!";

describe("A student has at most one valid card (PostgreSQL 16)", () => {
  let app: FastifyInstance;
  let db: FarabiDatabase;
  let pool: pg.Pool;
  let schoolId: string;
  let schoolCode: string;
  let staffId: string;
  let staffToken: string;

  let studentId: string;
  let schoolNumber: string;
  let studentCount = 0;

  const suffix = randomBytes(4).toString("hex").toUpperCase();

  const staff = (method: "POST" | "PATCH" | "GET", url: string, payload?: object) =>
    app.inject({
      method,
      url,
      headers: { authorization: `Bearer ${staffToken}` },
      ...(payload && { payload }),
    });

  const print = (confirmReprint = true) =>
    staff("POST", "/api/v1/students/cards/issue-pdf", {
      mode: "selected",
      studentIds: [studentId],
      confirmReprint,
    });
  const cancel = () => staff("POST", `/api/v1/students/${studentId}/cards/revoke`);

  async function barcode(): Promise<string | null> {
    const [row] = await db
      .select({ cardBarcode: students.cardBarcode })
      .from(students)
      .where(eq(students.id, studentId));
    return row!.cardBarcode;
  }

  /** Whether the desk recognises the student by this code. */
  async function deskAccepts(code: string): Promise<boolean> {
    const res = await staff("POST", "/api/v1/barcode/lookup", { code });
    if (res.statusCode === 403) return false;
    expect(res.statusCode).toBe(200);
    const body = res.json<BarcodeLookupResponse>();
    return body.kind === "STUDENT_CARD" && body.student.id === studentId;
  }

  /** Signs the student in with a code that the test knows. */
  async function signIn() {
    const session = await loginStudentByCard(app, db, { studentId });
    expect(session.res.statusCode).toBe(200);
    return {
      works: async () =>
        (
          await app.inject({
            method: "GET",
            url: "/api/v1/auth/me",
            headers: { authorization: `Bearer ${session.accessToken}` },
          })
        ).statusCode === 200,
      refreshes: async () =>
        (
          await app.inject({
            method: "POST",
            url: "/api/v1/auth/refresh",
            cookies: { [REFRESH_COOKIE_NAME]: session.refreshCookie },
          })
        ).statusCode === 200,
      codeWorks: async () =>
        (
          await app.inject({
            method: "POST",
            url: "/api/v1/auth/student-card-login",
            payload: {
              schoolCode,
              schoolNumber,
              cardCode: TEST_STUDENT_CARD_CODE,
            },
          })
        ).statusCode === 200,
    };
  }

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
      AUTH_RATE_LIMIT_MAX: "500",
      AUTH_RATE_LIMIT_WINDOW_MS: "60000",
    });
    ({ db, pool } = createDbClient(config.databaseUrl));
    app = await buildApp({ config, db, pool, logger: false });
    await app.ready();

    schoolCode = `VALID-${suffix}`;
    const [school] = await db
      .insert(schools)
      .values({
        code: schoolCode,
        name: `Sentetik Kart Geçerlilik Okulu ${suffix}`,
        city: "Düzce",
        district: "Merkez",
      })
      .returning({ id: schools.id });
    schoolId = school!.id;
    const username = `cv.librarian.${suffix.toLowerCase()}`;
    const [user] = await db
      .insert(users)
      .values({
        username,
        passwordHash: await hashPassword(PASSWORD),
        fullName: "Sentetik Kütüphaneci",
      })
      .returning({ id: users.id });
    staffId = user!.id;
    await db
      .insert(memberships)
      .values({ schoolId, userId: staffId, role: "librarian" });
    const login = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { username, password: PASSWORD },
    });
    staffToken = login.json<{ accessToken: string }>().accessToken;
  });

  beforeEach(async () => {
    studentCount += 1;
    schoolNumber = `${7000 + studentCount}`;
    const [student] = await db
      .insert(students)
      .values({
        schoolId,
        schoolNumber,
        firstName: "Sentetik",
        lastName: `Öğrenci ${studentCount}`,
        grade: "9",
        section: "A",
      })
      .returning({ id: students.id });
    studentId = student!.id;
  });

  afterAll(async () => {
    if (schoolId) {
      const linked = await db
        .select({ userId: students.userId })
        .from(students)
        .where(eq(students.schoolId, schoolId));
      await db.delete(auditLogs).where(eq(auditLogs.schoolId, schoolId));
      await db.delete(libraryCards).where(eq(libraryCards.schoolId, schoolId));
      await db.delete(students).where(eq(students.schoolId, schoolId));
      await db.delete(refreshTokens).where(eq(refreshTokens.schoolId, schoolId));
      await db.delete(memberships).where(eq(memberships.schoolId, schoolId));
      await db.delete(schools).where(eq(schools.id, schoolId));
      for (const { userId } of linked) {
        if (userId) await db.delete(users).where(eq(users.id, userId));
      }
      await db.delete(users).where(eq(users.id, staffId));
    }
    await app?.close();
    await pool?.end();
  });

  it("cancelling the card ends its barcode, its code and the open session", async () => {
    expect((await print()).statusCode).toBe(200);
    const printed = (await barcode())!;
    const session = await signIn();
    expect(await deskAccepts(printed)).toBe(true);
    expect(await session.works()).toBe(true);

    const cancelled = await cancel();
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json()).toEqual({ revokedCardsCount: 0, cardCodeRevoked: true });

    expect(await deskAccepts(printed)).toBe(false);
    expect(await session.works()).toBe(false);
    expect(await session.refreshes()).toBe(false);
    expect(await session.codeWorks()).toBe(false);

    const again = await cancel();
    expect(again.statusCode).toBe(409);
    expect(again.json<{ error: { code: string } }>().error.code).toBe(
      "CARD_ALREADY_REVOKED",
    );

    const audits = await db
      .select({ action: auditLogs.action, metadataJson: auditLogs.metadataJson })
      .from(auditLogs)
      .where(eq(auditLogs.entityId, studentId));
    expect(audits).toEqual([
      {
        action: "LIBRARY_CARD_REVOKED",
        metadataJson: {
          studentId,
          revokedCardsCount: 0,
          cardCodeRevoked: true,
          hasReason: false,
        },
      },
    ]);
  });

  it("printing a card again replaces the barcode, the code and an older frb_card_ card", async () => {
    const old = (
      await staff("POST", `/api/v1/students/${studentId}/cards/issue`)
    ).json<IssuedCardResponse>();
    expect(await deskAccepts(old.cardToken)).toBe(true);

    // No confirmation: the student has no login code yet.
    expect((await print(false)).statusCode).toBe(200);
    const first = (await barcode())!;
    expect(await deskAccepts(old.cardToken)).toBe(false);
    expect(await deskAccepts(first)).toBe(true);

    const session = await signIn();
    expect((await print(false)).statusCode).toBe(409);
    expect(await session.works()).toBe(true);
    expect(await deskAccepts(first)).toBe(true);

    expect((await print()).statusCode).toBe(200);
    const second = (await barcode())!;
    expect(second).not.toBe(first);
    expect(await deskAccepts(first)).toBe(false);
    expect(await deskAccepts(second)).toBe(true);
    expect(await session.works()).toBe(false);
    expect(await session.codeWorks()).toBe(false);
  });

  it("a new frb_card_ card ends the printed one", async () => {
    expect((await print()).statusCode).toBe(200);
    const printed = (await barcode())!;
    const session = await signIn();

    const issued = await staff("POST", `/api/v1/students/${studentId}/cards/issue`);
    expect(issued.statusCode).toBe(201);
    expect(await deskAccepts(issued.json<IssuedCardResponse>().cardToken)).toBe(true);
    expect(await deskAccepts(printed)).toBe(false);
    expect(await session.works()).toBe(false);
    expect(await session.codeWorks()).toBe(false);

    expect((await cancel()).json()).toEqual({
      revokedCardsCount: 1,
      cardCodeRevoked: false,
    });
  });

  it("the card of a deactivated student stays invalid after reactivation", async () => {
    expect((await print()).statusCode).toBe(200);
    const printed = (await barcode())!;
    for (const isActive of [false, true]) {
      const res = await staff("PATCH", `/api/v1/students/${studentId}`, { isActive });
      expect(res.statusCode).toBe(200);
    }
    expect(await barcode()).toBeNull();
    expect(await deskAccepts(printed)).toBe(false);
  });

  it("does not take STD and a school number for a card", async () => {
    expect(await deskAccepts(`STD${schoolNumber}`)).toBe(false);
    expect((await print()).statusCode).toBe(200);
    expect(await deskAccepts(`STD${schoolNumber}`)).toBe(false);
  });

  it("does not accept the barcode that a card kept from before without a code", async () => {
    await db
      .update(students)
      .set({ cardBarcode: `STD${schoolNumber}` })
      .where(eq(students.id, studentId));
    expect(await deskAccepts(`STD${schoolNumber}`)).toBe(false);
  });
});
