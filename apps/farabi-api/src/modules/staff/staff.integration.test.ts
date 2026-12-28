import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import {
  STAFF_ROLES,
  USER_ROLES,
  type PaginatedStaffAccountsResponse,
  type StaffCredentialsResponse,
  type UserRole,
} from "@farabi/shared";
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
import { waitForLockQueue } from "../../db/lock-queue.test-util";
import { deleteTestSchools } from "../../db/school-cleanup.test-util";
import { hashPassword } from "../auth/crypto";
import { REFRESH_COOKIE_NAME } from "../auth/routes";
import { loginStudentByCard } from "../auth/student-login.test-util";

const PASSWORD = "FarabiGorevli2026!";
const CHOSEN = "SentetikSecilen2026!";

describe("Staff accounts (PostgreSQL 16)", () => {
  let app: FastifyInstance;
  let db: FarabiDatabase;
  let pool: pg.Pool;
  let passwordHash: string;
  let schoolId: string;
  let schoolCode: string;
  let otherSchoolId: string;
  let otherSchoolCode: string;
  let admin: { id: string; username: string; token: string };
  const schoolIds: string[] = [];

  const suffix = randomBytes(4).toString("hex");
  let sequence = 0;

  function nextLabel(): string {
    sequence += 1;
    return `${suffix}${sequence}`;
  }

  function request(
    token: string | null,
    method: "GET" | "POST" | "PATCH",
    url: string,
    payload?: Record<string, unknown>,
  ) {
    return app.inject({
      method,
      url,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      payload,
    });
  }

  function login(username: string, password = PASSWORD, code?: string) {
    return app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { username, password, schoolCode: code, loginScope: "staff" },
    });
  }

  async function insertSchool() {
    const code = `STF-${nextLabel()}`.toUpperCase();
    const [school] = await db
      .insert(schools)
      .values({
        code,
        name: `Sentetik Görevli Okulu ${code}`,
        city: "Düzce",
        district: "Merkez",
      })
      .returning({ id: schools.id });
    schoolIds.push(school!.id);
    return { id: school!.id, code };
  }

  /** An account made directly in the database, with a password the test knows. */
  async function insertAccount(
    role: UserRole,
    options: { inSchoolId?: string; fullName?: string } = {},
  ) {
    const username = `stf.${nextLabel()}`;
    const [user] = await db
      .insert(users)
      .values({
        username,
        passwordHash,
        fullName: options.fullName ?? "Sentetik Kişi",
      })
      .returning({ id: users.id });
    await db.insert(memberships).values({
      schoolId: options.inSchoolId ?? schoolId,
      userId: user!.id,
      role,
    });
    return { id: user!.id, username };
  }

  async function insertSignedIn(
    role: UserRole,
    options: Parameters<typeof insertAccount>[1] = {},
  ) {
    const account = await insertAccount(role, options);
    if (role === "student") {
      const session = await loginStudentByCard(app, db, {
        schoolId,
        userId: account.id,
        ensureStudentRow: true,
      });
      return { ...account, token: session.accessToken, refreshToken: "" };
    }
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { username: account.username, password: PASSWORD },
    });
    expect(res.statusCode, res.body).toBe(200);
    return {
      ...account,
      token: res.json<{ accessToken: string }>().accessToken,
      refreshToken: res.cookies.find((c) => c.name === REFRESH_COOKIE_NAME)!.value,
    };
  }

  function createStaff(
    payload: Record<string, unknown>,
    token: string | null = admin.token,
  ) {
    return request(token, "POST", "/api/v1/staff", payload);
  }

  function setActive(
    userId: string,
    isActive: boolean,
    token: string | null = admin.token,
  ) {
    return request(token, "PATCH", `/api/v1/staff/${userId}`, { isActive });
  }

  function resetPassword(userId: string, token: string | null = admin.token) {
    return request(token, "POST", `/api/v1/staff/${userId}/reset-password`);
  }

  async function listed(query = "", token = admin.token) {
    const res = await request(token, "GET", `/api/v1/staff?${query}`);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<PaginatedStaffAccountsResponse>();
  }

  async function stored(userId: string) {
    const [row] = await db
      .select({
        hash: users.passwordHash,
        flag: users.mustChangePassword,
        userActive: users.isActive,
        memberActive: memberships.isActive,
      })
      .from(users)
      .innerJoin(memberships, eq(memberships.userId, users.id))
      .where(eq(users.id, userId))
      .limit(1);
    return row!;
  }

  async function openSessionCount(userId: string) {
    const rows = await db
      .select({ id: refreshTokens.id })
      .from(refreshTokens)
      .where(
        and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)),
      );
    return rows.length;
  }

  async function staffAuditOf(userId: string) {
    const rows = await db
      .select({
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        actor: auditLogs.actorUserId,
        metadata: auditLogs.metadataJson,
      })
      .from(auditLogs)
      .where(eq(auditLogs.entityId, userId))
      .orderBy(auditLogs.createdAt);
    return rows.filter((row) => row.action.startsWith("STAFF_"));
  }

  beforeAll(async () => {
    const config = loadConfig({
      NODE_ENV: "test",
      DATABASE_URL: process.env.DATABASE_URL,
      JWT_ACCESS_SECRET: "test-jwt-access-secret-minimum-32-characters!!",
      JWT_REFRESH_SECRET: "test-jwt-refresh-secret-minimum-32-characters!!",
      CORS_ORIGINS: "http://localhost:5173",
      API_PORT: "3000",
      AUTH_RATE_LIMIT_MAX: "500",
    });
    const client = createDbClient(config.databaseUrl);
    db = client.db;
    pool = client.pool;
    app = await buildApp({ config, db, pool, logger: false });
    passwordHash = await hashPassword(PASSWORD);
    ({ id: otherSchoolId, code: otherSchoolCode } = await insertSchool());
  });

  // A school of its own for every test: the rules depend on who else is an administrator there.
  beforeEach(async () => {
    ({ id: schoolId, code: schoolCode } = await insertSchool());
    admin = await insertSignedIn("school_admin", { fullName: "Sentetik Yönetici" });
  });

  afterAll(async () => {
    try {
      await app.close();
      await deleteTestSchools(db, schoolIds);
    } finally {
      await pool.end();
    }
  });

  describe("creating", () => {
    it.each(STAFF_ROLES)(
      "opens a working %s account that has to choose its own password",
      async (role) => {
        const username = `yeni.${nextLabel()}`;
        const res = await createStaff({
          fullName: " Sentetik  Işık ",
          username: username.toUpperCase(),
          role,
        });
        expect(res.statusCode, res.body).toBe(201);
        expect(res.headers["cache-control"]).toBe("no-store");
        const created = res.json<StaffCredentialsResponse>();
        expect(created).toEqual({
          staff: {
            userId: expect.any(String),
            fullName: "Sentetik Işık",
            username,
            role,
            isActive: true,
          },
          schoolCode,
          temporaryPassword: expect.any(String),
        });
        const { userId } = created.staff;

        const session = await login(username, created.temporaryPassword);
        expect(session.json()).toMatchObject({
          user: { role, schoolCode, mustChangePassword: true },
        });
        const changed = await request(
          session.json<{ accessToken: string }>().accessToken,
          "POST",
          "/api/v1/auth/change-password",
          { currentPassword: created.temporaryPassword, newPassword: CHOSEN },
        );
        expect(changed.statusCode, changed.body).toBe(200);
        const { accessToken } = changed.json<{ accessToken: string }>();
        // Only a new administrator can manage staff in turn.
        expect((await request(accessToken, "GET", "/api/v1/staff")).statusCode).toBe(
          role === "school_admin" ? 200 : 403,
        );
        // The desk is open to all three.
        expect(
          (
            await request(accessToken, "POST", "/api/v1/barcode/lookup", {
              code: "STF-YOK",
            })
          ).statusCode,
        ).toBe(200);

        // KVKK: the audit entry says what was opened, not for whom.
        expect(await staffAuditOf(userId)).toEqual([
          {
            action: "STAFF_CREATED",
            entityType: "user",
            actor: admin.id,
            metadata: { role },
          },
        ]);
      },
    );

    it("refuses a taken username, here or at another school, in the same words", async () => {
      const here = await insertAccount("teacher");
      const elsewhere = await insertAccount("librarian", { inSchoolId: otherSchoolId });
      const bodies = [];
      for (const { id, username } of [here, elsewhere]) {
        const before = await stored(id);
        const res = await createStaff({
          fullName: "Sentetik Görevli",
          username,
          role: "librarian",
        });
        expect(res.statusCode).toBe(409);
        expect(res.json()).toMatchObject({ error: { code: "USERNAME_TAKEN" } });
        expect(await stored(id)).toEqual(before);
        bodies.push(res.body);
      }
      expect(bodies[0]).toBe(bodies[1]);
    });

    it.each(["teacher", "student", "superuser", undefined])(
      "refuses the role %s",
      async (role) => {
        const username = `rol.${nextLabel()}`;
        const res = await createStaff({ fullName: "Sentetik Görevli", username, role });
        expect(res.statusCode).toBe(400);
        expect((await listed(`q=${username}`)).items).toEqual([]);
      },
    );
  });

  describe("listing", () => {
    it("shows the school's staff only: active before inactive, administrators first", async () => {
      const assistant = await insertAccount("student_assistant", { fullName: "Sentetik Ali" });
      const former = await insertAccount("school_admin", { fullName: "Sentetik Eski" });
      const librarian = await insertAccount("librarian", { fullName: "Sentetik IŞIL" });
      await insertAccount("teacher");
      await insertAccount("student");
      await insertAccount("librarian", { inSchoolId: otherSchoolId });
      expect((await setActive(former.id, false)).statusCode).toBe(200);

      const all = await listed();
      expect(all.meta).toEqual({ page: 1, limit: 25, total: 4, totalPages: 1 });
      expect(all.items).toEqual([
        {
          userId: admin.id,
          fullName: "Sentetik Yönetici",
          username: admin.username,
          role: "school_admin",
          isActive: true,
        },
        expect.objectContaining({ userId: librarian.id, role: "librarian" }),
        expect.objectContaining({ userId: assistant.id, role: "student_assistant" }),
        expect.objectContaining({ userId: former.id, isActive: false }),
      ]);

      const ids = async (query: string) =>
        (await listed(query)).items.map((item) => item.userId);
      expect(await ids("isActive=false")).toEqual([former.id]);
      expect(await ids(`q=${encodeURIComponent("ışıl")}`)).toEqual([librarian.id]);
      expect(await ids(`q=${assistant.username}`)).toEqual([assistant.id]);
      expect(await ids("limit=2&page=2")).toEqual([assistant.id, former.id]);
    });
  });

  describe("deactivating", () => {
    it("ends the sessions and the login, and opens them again with the same password", async () => {
      const librarian = await insertSignedIn("librarian");

      const closed = await setActive(librarian.id, false);
      expect(closed.statusCode, closed.body).toBe(200);
      expect(closed.json()).toMatchObject({
        userId: librarian.id,
        role: "librarian",
        isActive: false,
      });
      expect(await openSessionCount(librarian.id)).toBe(0);
      expect(
        (await request(librarian.token, "GET", "/api/v1/auth/me")).statusCode,
      ).toBe(401);
      expect((await login(librarian.username)).statusCode).toBe(401);

      expect((await setActive(librarian.id, true)).statusCode).toBe(200);
      expect((await login(librarian.username)).statusCode).toBe(200);
      expect((await staffAuditOf(librarian.id)).map((a) => [a.action, a.metadata])).toEqual([
        ["STAFF_DEACTIVATED", { role: "librarian" }],
        ["STAFF_REACTIVATED", { role: "librarian" }],
      ]);
    });

    it("changes and records nothing when the account already is as asked", async () => {
      const librarian = await insertSignedIn("librarian");
      expect((await setActive(librarian.id, true)).statusCode).toBe(200);
      expect(await openSessionCount(librarian.id)).toBe(1);
      expect(await staffAuditOf(librarian.id)).toEqual([]);
    });

    it("lets an administrator who has left be closed by the next one", async () => {
      const successor = await insertSignedIn("school_admin");
      expect((await setActive(admin.id, false, successor.token)).statusCode).toBe(200);
      expect((await login(admin.username)).statusCode).toBe(401);
    });

    it("refuses the own account, so that the school always keeps an administrator", async () => {
      await insertAccount("school_admin");
      const res = await setActive(admin.id, false);
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ error: { code: "OWN_ACCOUNT" } });
      expect(await stored(admin.id)).toMatchObject({ memberActive: true, userActive: true });
      expect(await openSessionCount(admin.id)).toBe(1);
    });

    it("keeps one of two administrators who close each other at the same moment", async () => {
      const second = await insertSignedIn("school_admin");
      const holder = await pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query("SELECT id FROM memberships WHERE school_id = $1 FOR UPDATE", [
          schoolId,
        ]);
        // Both requests have passed the login check and wait for the same two rows.
        const first = Promise.resolve(setActive(second.id, false, admin.token));
        await waitForLockQueue(pool, holder, 1);
        const other = Promise.resolve(setActive(admin.id, false, second.token));
        await waitForLockQueue(pool, holder, 2);
        await holder.query("COMMIT");
        expect([(await first).statusCode, (await other).statusCode]).toEqual([200, 401]);
      } finally {
        holder.release(true);
      }
      expect((await stored(admin.id)).memberActive).toBe(true);
      expect((await stored(second.id)).memberActive).toBe(false);
    });
  });

  describe("resetting the password", () => {
    it.each(STAFF_ROLES)(
      "gives a %s a temporary password once and ends the sessions",
      async (role) => {
        const target = await insertSignedIn(role, { fullName: "Sentetik Unutkan" });
        const res = await resetPassword(target.id);
        expect(res.statusCode, res.body).toBe(200);
        expect(res.headers["cache-control"]).toBe("no-store");
        const { temporaryPassword, ...rest } = res.json<StaffCredentialsResponse>();
        expect(rest).toEqual({
          staff: {
            userId: target.id,
            fullName: "Sentetik Unutkan",
            username: target.username,
            role,
            isActive: true,
          },
          schoolCode,
        });

        const refresh = await app.inject({
          method: "POST",
          url: "/api/v1/auth/refresh",
          cookies: { [REFRESH_COOKIE_NAME]: target.refreshToken },
        });
        expect(refresh.statusCode).toBe(401);
        expect((await login(target.username)).statusCode).toBe(401);
        expect((await login(target.username, temporaryPassword)).json()).toMatchObject({
          user: { role, mustChangePassword: true },
        });
        expect(await staffAuditOf(target.id)).toEqual([
          {
            action: "STAFF_PASSWORD_RESET",
            entityType: "user",
            actor: admin.id,
            metadata: { role },
          },
        ]);
      },
    );

    it("refuses the own, an inactive and a shared account, and changes nothing", async () => {
      const inactive = await insertAccount("librarian");
      expect((await setActive(inactive.id, false)).statusCode).toBe(200);
      // A password works at every school, so this one would open the other school's door too.
      const shared = await insertAccount("librarian");
      await db.insert(memberships).values({
        schoolId: otherSchoolId,
        userId: shared.id,
        role: "teacher",
        isActive: false,
      });
      for (const [id, code] of [
        [admin.id, "OWN_ACCOUNT"],
        [inactive.id, "STAFF_INACTIVE"],
        [shared.id, "STAFF_AT_ANOTHER_SCHOOL"],
      ] as const) {
        const before = await stored(id);
        const res = await resetPassword(id);
        expect(res.statusCode, code).toBe(409);
        expect(res.json()).toMatchObject({ error: { code } });
        expect(res.body).not.toContain(otherSchoolCode);
        expect(await stored(id)).toEqual(before);
      }
    });
  });

  describe("who may do it", () => {
    it("refuses everyone but administrators, and changes nothing", async () => {
      const target = await insertAccount("student_assistant");
      const before = await stored(target.id);
      const username = `yasak.${nextLabel()}`;
      const callers: { token: string | null; status: number }[] = [
        { token: null, status: 401 },
      ];
      for (const role of USER_ROLES.filter((r) => r !== "school_admin")) {
        callers.push({ token: (await insertSignedIn(role)).token, status: 403 });
      }
      expect(callers).toHaveLength(5);
      for (const { token, status } of callers) {
        for (const res of [
          await request(token, "GET", "/api/v1/staff"),
          await createStaff(
            { fullName: "Sentetik Görevli", username, role: "school_admin" },
            token,
          ),
          await setActive(target.id, false, token),
          await resetPassword(target.id, token),
        ]) {
          expect(res.statusCode).toBe(status);
          expect(res.body).not.toContain(target.username);
        }
      }
      expect((await listed(`q=${username}`)).items).toEqual([]);
      expect(await stored(target.id)).toEqual(before);
    });

    it("answers 404 for another school's staff and for anyone who is not staff", async () => {
      const targets = [
        await insertAccount("librarian", { inSchoolId: otherSchoolId }),
        await insertAccount("teacher"),
        await insertAccount("student"),
      ];
      for (const id of [...targets.map((t) => t.id), randomUUID()]) {
        for (const res of [await setActive(id, false), await resetPassword(id)]) {
          expect(res.statusCode).toBe(404);
          expect(res.json()).toMatchObject({ error: { code: "STAFF_NOT_FOUND" } });
        }
      }
      for (const { id } of targets) {
        expect(await stored(id)).toEqual({
          hash: passwordHash,
          flag: false,
          userActive: true,
          memberActive: true,
        });
      }
      expect((await setActive("gecersiz", false)).statusCode).toBe(400);
      expect((await resetPassword("gecersiz")).statusCode).toBe(400);
    });
  });
});
