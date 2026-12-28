import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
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
  memberships,
  readingEntries,
  readingGoals,
  readingJournals,
  readingSocialProfiles,
  refreshTokens,
  schoolMaterials,
  schools,
  studentFollows,
  students,
  users,
  type FarabiDatabase,
} from "../../db/index";
import { hashPassword } from "../auth/crypto";
import { loginStudentByCard } from "../auth/student-login.test-util";

const TEST_ACCESS_SECRET = "test-jwt-access-secret-minimum-32-characters!!";
const TEST_REFRESH_SECRET = "test-jwt-refresh-secret-minimum-32-characters!!";
const SEED_PASSWORD = process.env.SEED_DEFAULT_PASSWORD ?? "FarabiDev2026!";

describe("Offline Discover, ISBN Lookup & Opt-In Peer Social Integration (PostgreSQL 16)", () => {
  let app: FastifyInstance;
  let db: FarabiDatabase;
  let pool: pg.Pool;
  let config: ApiConfig;

  let schoolAdminTokenA: string;
  let librarianTokenA: string;
  let studentAToken: string;
  let studentBToken: string;
  let otherSchoolStudentToken: string;

  let schoolAId: string;
  let schoolBId: string;
  let studentAUserId: string;
  let studentBUserId: string;
  let otherSchoolStudentUserId: string;
  let unitAId: string;

  let matReadId: string;
  let matSameAuthorId: string;
  let matSameDewey3Id: string;
  let createdCatalogIds: string[] = [];
  let createdMaterialIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdStudentIds: string[] = [];

  const suffix = String(Date.now()).slice(-6);
  const testIsbn = `9789759${suffix}`.slice(0, 13);
  const privateNoteSecret = `GIZLI-NOT-SIZMAMALI-${suffix}`;

  async function loginAs(
    username: string,
    password = SEED_PASSWORD,
  ): Promise<string> {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { username, password },
    });
    expect(res.statusCode).toBe(200);
    return res.json<{ accessToken: string }>().accessToken;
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

    const passwordHash = await hashPassword(SEED_PASSWORD);

    // Create isolated School A + library unit + users so concurrent tests can never race
    const [schoolA] = await db
      .insert(schools)
      .values({
        code: `SOC-A-${suffix}`,
        name: `Sentetik Okul A ${suffix}`,
        city: "Düzce",
        district: "Merkez",
        socialFeedEnabled: true,
      })
      .returning({ id: schools.id });
    schoolAId = schoolA!.id;

    const [unitA] = await db
      .insert(libraryUnits)
      .values({
        schoolId: schoolAId,
        name: `Ana Kütüphane ${suffix}`,
        unitType: "main",
        isActive: true,
      })
      .returning({ id: libraryUnits.id });
    unitAId = unitA!.id;

    async function createIsolatedUser(
      schoolId: string,
      role: "school_admin" | "librarian" | "student",
      username: string,
      fullName: string,
    ): Promise<string> {
      const [u] = await db
        .insert(users)
        .values({
          username,
          passwordHash,
          fullName,
          isActive: true,
        })
        .returning({ id: users.id });
      const userId = u!.id;
      createdUserIds.push(userId);
      await db.insert(memberships).values({
        schoolId,
        userId,
        role,
        isActive: true,
      });
      return userId;
    }

    const adminUsername = `social.admin.${suffix}`;
    await createIsolatedUser(
      schoolAId,
      "school_admin",
      adminUsername,
      `Sentetik Yönetici ${suffix}`,
    );
    schoolAdminTokenA = await loginAs(adminUsername);

    const librarianUsername = `social.lib.${suffix}`;
    await createIsolatedUser(
      schoolAId,
      "librarian",
      librarianUsername,
      `Sentetik Kütüphaneci ${suffix}`,
    );
    librarianTokenA = await loginAs(librarianUsername);

    const studentAUsername = `social.peer.a.${suffix}`;
    studentAUserId = await createIsolatedUser(
      schoolAId,
      "student",
      studentAUsername,
      `Sentetik Arkadaş A ${suffix}`,
    );
    const [stuA] = await db
      .insert(students)
      .values({
        schoolId: schoolAId,
        userId: studentAUserId,
        schoolNumber: `970${suffix}`.slice(0, 8),
        firstName: "Sentetik",
        lastName: `Öğrenci A ${suffix}`,
        grade: "10",
        section: "B",
        isActive: true,
      })
      .returning({ id: students.id });
    createdStudentIds.push(stuA!.id);
    const stuACard = await loginStudentByCard(app, db, {
      schoolId: schoolAId,
      studentId: stuA!.id,
    });
    expect(stuACard.res.statusCode).toBe(200);
    studentAToken = stuACard.accessToken;

    const studentBUsername = `social.peer.b.${suffix}`;
    studentBUserId = await createIsolatedUser(
      schoolAId,
      "student",
      studentBUsername,
      `Sentetik Arkadaş B ${suffix}`,
    );
    const [stuB] = await db
      .insert(students)
      .values({
        schoolId: schoolAId,
        userId: studentBUserId,
        schoolNumber: `980${suffix}`.slice(0, 8),
        firstName: "Sentetik",
        lastName: `Arkadaş ${suffix}`,
        grade: "10",
        section: "B",
        isActive: true,
      })
      .returning({ id: students.id });
    createdStudentIds.push(stuB!.id);
    const stuBCard = await loginStudentByCard(app, db, {
      schoolId: schoolAId,
      studentId: stuB!.id,
    });
    expect(stuBCard.res.statusCode).toBe(200);
    studentBToken = stuBCard.accessToken;

    // Create School B + Student C for cross-school isolation test
    const [schoolB] = await db
      .insert(schools)
      .values({
        code: `SOC-B-${suffix}`,
        name: `Sentetik Okul B ${suffix}`,
        city: "Düzce",
        district: "Merkez",
      })
      .returning({ id: schools.id });
    schoolBId = schoolB!.id;

    const [userC] = await db
      .insert(users)
      .values({
        username: `social.other.${suffix}`,
        passwordHash,
        fullName: `Dış Okul Öğrencisi ${suffix}`,
        isActive: true,
      })
      .returning({ id: users.id });
    otherSchoolStudentUserId = userC!.id;
    createdUserIds.push(otherSchoolStudentUserId);

    await db.insert(memberships).values({
      schoolId: schoolBId,
      userId: otherSchoolStudentUserId,
      role: "student",
      isActive: true,
    });

    const [stuC] = await db
      .insert(students)
      .values({
        schoolId: schoolBId,
        userId: otherSchoolStudentUserId,
        schoolNumber: `770${suffix}`.slice(0, 8),
        firstName: "Dış",
        lastName: `Öğrenci ${suffix}`,
        grade: "10",
        section: "B",
        isActive: true,
      })
      .returning({ id: students.id });
    createdStudentIds.push(stuC!.id);
    const stuCCard = await loginStudentByCard(app, db, {
      schoolId: schoolBId,
      studentId: stuC!.id,
    });
    expect(stuCCard.res.statusCode).toBe(200);
    otherSchoolStudentToken = stuCCard.accessToken;

    // Seed School B student social profile directly (student social write routes are locked with 403)
    await db.insert(readingSocialProfiles).values({
      schoolId: schoolBId,
      userId: otherSchoolStudentUserId,
      socialOptIn: true,
    });

    // Seed 3 books for offline discovery + ISBN lookup in School A
    const authorKey = `Sentetik Öneri Yazarı ${suffix}`;
    const [cat1] = await db
      .insert(catalogRecords)
      .values({
        title: `Keşif Ana Kitap ${suffix}`,
        author: authorKey,
        isbn: testIsbn,
        deweyCode: "811",
        materialType: "book",
        language: "tr",
        pageCount: 220,
      })
      .returning({ id: catalogRecords.id });
    const [cat2] = await db
      .insert(catalogRecords)
      .values({
        title: `Aynı Yazar Önerisi ${suffix}`,
        author: authorKey,
        deweyCode: "813",
        materialType: "book",
        language: "tr",
        pageCount: 180,
      })
      .returning({ id: catalogRecords.id });
    const [cat3] = await db
      .insert(catalogRecords)
      .values({
        title: `Aynı Dewey Önerisi ${suffix}`,
        author: `Başka Yazar ${suffix}`,
        deweyCode: "811",
        materialType: "book",
        language: "tr",
        pageCount: 160,
      })
      .returning({ id: catalogRecords.id });

    createdCatalogIds = [cat1!.id, cat2!.id, cat3!.id];

    const [sm1] = await db
      .insert(schoolMaterials)
      .values({ schoolId: schoolAId, catalogRecordId: cat1!.id })
      .returning({ id: schoolMaterials.id });
    const [sm2] = await db
      .insert(schoolMaterials)
      .values({ schoolId: schoolAId, catalogRecordId: cat2!.id })
      .returning({ id: schoolMaterials.id });
    const [sm3] = await db
      .insert(schoolMaterials)
      .values({ schoolId: schoolAId, catalogRecordId: cat3!.id })
      .returning({ id: schoolMaterials.id });

    matReadId = sm1!.id;
    matSameAuthorId = sm2!.id;
    matSameDewey3Id = sm3!.id;
    createdMaterialIds = [matReadId, matSameAuthorId, matSameDewey3Id];

    await db.insert(copies).values([
      {
        schoolId: schoolAId,
        schoolMaterialId: matReadId,
        unitId: unitAId,
        assetNumber: `SOC-A-${suffix}`,
        loanStatus: "available",
      },
      {
        schoolId: schoolAId,
        schoolMaterialId: matSameAuthorId,
        unitId: unitAId,
        assetNumber: `SOC-B-${suffix}`,
        loanStatus: "available",
      },
      {
        schoolId: schoolAId,
        schoolMaterialId: matSameDewey3Id,
        unitId: unitAId,
        assetNumber: `SOC-C-${suffix}`,
        loanStatus: "available",
      },
    ]);
  });

  afterAll(async () => {
    try {
      const testSchoolIds = [schoolAId, schoolBId].filter(Boolean);
      if (testSchoolIds.length > 0) {
        await db
          .delete(auditLogs)
          .where(inArray(auditLogs.schoolId, testSchoolIds));
        await db
          .delete(studentFollows)
          .where(inArray(studentFollows.schoolId, testSchoolIds));
        await db
          .delete(readingSocialProfiles)
          .where(inArray(readingSocialProfiles.schoolId, testSchoolIds));
        await db
          .delete(readingJournals)
          .where(inArray(readingJournals.schoolId, testSchoolIds));
        await db
          .delete(readingEntries)
          .where(inArray(readingEntries.schoolId, testSchoolIds));
        await db
          .delete(readingGoals)
          .where(inArray(readingGoals.schoolId, testSchoolIds));
      }

      for (const mId of createdMaterialIds) {
        await db.delete(copies).where(eq(copies.schoolMaterialId, mId));
        await db.delete(schoolMaterials).where(eq(schoolMaterials.id, mId));
      }
      for (const cId of createdCatalogIds) {
        await db.delete(catalogRecords).where(eq(catalogRecords.id, cId));
      }
      for (const sId of createdStudentIds) {
        await db.delete(students).where(eq(students.id, sId));
      }
      if (testSchoolIds.length > 0) {
        await db
          .delete(refreshTokens)
          .where(inArray(refreshTokens.schoolId, testSchoolIds));
        await db
          .delete(memberships)
          .where(inArray(memberships.schoolId, testSchoolIds));
        await db
          .delete(libraryUnits)
          .where(inArray(libraryUnits.schoolId, testSchoolIds));
        await db.delete(schools).where(inArray(schools.id, testSchoolIds));
      }
      if (createdUserIds.length > 0) {
        await db.delete(users).where(inArray(users.id, createdUserIds));
      }
    } finally {
      await app?.close();
      await pool?.end();
    }
  });

  it("ranks offline personalized recommendations by author and Dewey code", async () => {
    // Student cannot mutate reading entries directly (403)
    const blockedAdd = await app.inject({
      method: "POST",
      url: "/api/v1/reading/entries",
      headers: { authorization: `Bearer ${studentAToken}` },
      payload: {
        schoolMaterialId: matReadId,
        shelf: "read",
        rating: 5,
      },
    });
    expect(blockedAdd.statusCode).toBe(403);

    // Seed read entry directly to verify discover ranking + shelf summaries
    await db.insert(readingEntries).values({
      schoolId: schoolAId,
      userId: studentAUserId,
      schoolMaterialId: matReadId,
      shelf: "read",
      rating: 5,
      finishedAt: new Date(),
    });

    const discoverRes = await app.inject({
      method: "GET",
      url: "/api/v1/reading/discover",
      headers: { authorization: `Bearer ${studentAToken}` },
    });
    expect(discoverRes.statusCode).toBe(200);
    const data = discoverRes.json<{
      personalized: Array<{ materialId: string; reasonLabel: string }>;
      popularInSchool: Array<{ materialId: string }>;
      recentlyAdded: Array<{ materialId: string }>;
    }>();

    // Already-read book must not appear in personalized
    expect(data.personalized.some((i) => i.materialId === matReadId)).toBe(false);

    const authorRec = data.personalized.find(
      (i) => i.materialId === matSameAuthorId,
    );
    const deweyRec = data.personalized.find(
      (i) => i.materialId === matSameDewey3Id,
    );
    expect(authorRec?.reasonLabel).toBe("Aynı yazardan");
    expect(deweyRec?.reasonLabel).toContain("Dewey 811");
    expect(data.recentlyAdded.length).toBeGreaterThan(0);

    // Ensure zero PII in discover payload
    expect(discoverRes.body).not.toContain(`970${suffix}`.slice(0, 8));
    expect(discoverRes.body).not.toContain(`Öğrenci A ${suffix}`);
  });

  it("defaults social_opt_in to false and keeps non-opted-in users invisible", async () => {
    const statusRes = await app.inject({
      method: "GET",
      url: "/api/v1/reading/social/status",
      headers: { authorization: `Bearer ${studentAToken}` },
    });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json<{ socialOptIn: boolean; schoolSocialEnabled: boolean }>()).toMatchObject({
      schoolSocialEnabled: true,
      socialOptIn: false,
    });

    // Cannot list peers before opting in
    const peersBlocked = await app.inject({
      method: "GET",
      url: "/api/v1/reading/social/peers",
      headers: { authorization: `Bearer ${studentAToken}` },
    });
    expect(peersBlocked.statusCode).toBe(403);

    // Librarian role cannot access student social endpoints
    const staffBlocked = await app.inject({
      method: "GET",
      url: "/api/v1/reading/social/status",
      headers: { authorization: `Bearer ${librarianTokenA}` },
    });
    expect(staffBlocked.statusCode).toBe(403);
  });

  it("blocks student social & journal mutations with 403 and preserves read-only privacy & cross-school isolation", async () => {
    // Student write endpoints are strictly locked down with 403
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: "/api/v1/reading/social/opt-in",
          headers: { authorization: `Bearer ${studentAToken}` },
          payload: { socialOptIn: true },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/v1/reading/social/follow/${studentBUserId}`,
          headers: { authorization: `Bearer ${studentAToken}` },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: `/api/v1/reading/social/follow/${studentBUserId}`,
          headers: { authorization: `Bearer ${studentAToken}` },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/v1/reading/entries",
          headers: { authorization: `Bearer ${studentBToken}` },
          payload: {
            schoolMaterialId: matSameAuthorId,
            shelf: "read",
            rating: 4,
          },
        })
      ).statusCode,
    ).toBe(403);

    // Seed Student B read entry + private journal directly
    const [bEntry] = await db
      .insert(readingEntries)
      .values({
        schoolId: schoolAId,
        userId: studentBUserId,
        schoolMaterialId: matSameAuthorId,
        shelf: "read",
        rating: 4,
        finishedAt: new Date(),
      })
      .returning({ id: readingEntries.id });

    await db.insert(readingJournals).values({
      schoolId: schoolAId,
      userId: studentBUserId,
      readingEntryId: bEntry!.id,
      entryType: "note",
      pageNumber: 12,
      content: privateNoteSecret,
    });

    // Student A opted in while Student B is opted out
    await db.insert(readingSocialProfiles).values({
      schoolId: schoolAId,
      userId: studentAUserId,
      socialOptIn: true,
    });

    // Student B and cross-school Student C must NOT appear in peers list
    const peersBefore = await app.inject({
      method: "GET",
      url: "/api/v1/reading/social/peers",
      headers: { authorization: `Bearer ${studentAToken}` },
    });
    expect(peersBefore.statusCode).toBe(200);
    expect(
      peersBefore.json<{ items: Array<{ userId: string }> }>().items.some(
        (p) => p.userId === studentBUserId || p.userId === otherSchoolStudentUserId,
      ),
    ).toBe(false);

    // Opt Student B in and follow directly in DB to verify feed privacy & opt-out hiding
    await db.insert(readingSocialProfiles).values({
      schoolId: schoolAId,
      userId: studentBUserId,
      socialOptIn: true,
    });
    await db.insert(studentFollows).values({
      schoolId: schoolAId,
      followerUserId: studentAUserId,
      followedUserId: studentBUserId,
    });

    const peersAfter = await app.inject({
      method: "GET",
      url: "/api/v1/reading/social/peers",
      headers: { authorization: `Bearer ${studentAToken}` },
    });
    const peerB = peersAfter
      .json<{ items: Array<Record<string, unknown>> }>()
      .items.find((p) => p.userId === studentBUserId);
    expect(peerB).toBeTruthy();
    expect("schoolNumber" in peerB!).toBe(false);
    expect("email" in peerB!).toBe(false);

    const feedRes = await app.inject({
      method: "GET",
      url: "/api/v1/reading/social/feed?scope=following",
      headers: { authorization: `Bearer ${studentAToken}` },
    });
    expect(feedRes.statusCode).toBe(200);
    expect(feedRes.body).not.toContain(privateNoteSecret);
    expect(
      feedRes.json<{
        items: Array<{ eventType: string; actorUserId: string; rating: number | null }>;
      }>().items.some(
        (ev) =>
          ev.eventType === "FINISHED_BOOK" &&
          ev.actorUserId === studentBUserId &&
          ev.rating === 4,
      ),
    ).toBe(true);

    // School B student cannot see School A's feed
    const otherSchoolFeed = await app.inject({
      method: "GET",
      url: "/api/v1/reading/social/feed?scope=following",
      headers: { authorization: `Bearer ${otherSchoolStudentToken}` },
    });
    expect(otherSchoolFeed.statusCode).toBe(200);
    expect(otherSchoolFeed.json<{ items: unknown[] }>().items).toEqual([]);

    // Student B opts out -> instantly disappears from Student A's feed
    await db
      .update(readingSocialProfiles)
      .set({ socialOptIn: false })
      .where(
        and(
          eq(readingSocialProfiles.schoolId, schoolAId),
          eq(readingSocialProfiles.userId, studentBUserId),
        ),
      );
    const feedAfterOptOut = await app.inject({
      method: "GET",
      url: "/api/v1/reading/social/feed?scope=following",
      headers: { authorization: `Bearer ${studentAToken}` },
    });
    expect(
      feedAfterOptOut
        .json<{ items: Array<{ actorUserId: string }> }>()
        .items.some((ev) => ev.actorUserId === studentBUserId),
    ).toBe(false);
  });

  it("enforces school-admin kill-switch (social_feed_enabled = false)", async () => {
    const disableRes = await app.inject({
      method: "PATCH",
      url: "/api/v1/ops/policy",
      headers: { authorization: `Bearer ${schoolAdminTokenA}` },
      payload: { socialFeedEnabled: false },
    });
    expect(disableRes.statusCode).toBe(200);
    expect(
      disableRes.json<{ policy: { socialFeedEnabled: boolean } }>().policy
        .socialFeedEnabled,
    ).toBe(false);

    const statusDisabled = await app.inject({
      method: "GET",
      url: "/api/v1/reading/social/status",
      headers: { authorization: `Bearer ${studentAToken}` },
    });
    expect(statusDisabled.statusCode).toBe(200);
    expect(
      statusDisabled.json<{ schoolSocialEnabled: boolean }>()
        .schoolSocialEnabled,
    ).toBe(false);

    const optInBlocked = await app.inject({
      method: "PATCH",
      url: "/api/v1/reading/social/opt-in",
      headers: { authorization: `Bearer ${studentAToken}` },
      payload: { socialOptIn: true },
    });
    expect(optInBlocked.statusCode).toBe(403);

    const feedBlocked = await app.inject({
      method: "GET",
      url: "/api/v1/reading/social/feed?scope=following",
      headers: { authorization: `Bearer ${studentAToken}` },
    });
    expect(feedBlocked.statusCode).toBe(403);

    // Restore ON
    const enableRes = await app.inject({
      method: "PATCH",
      url: "/api/v1/ops/policy",
      headers: { authorization: `Bearer ${schoolAdminTokenA}` },
      payload: { socialFeedEnabled: true },
    });
    expect(enableRes.statusCode).toBe(200);
    expect(
      enableRes.json<{ policy: { socialFeedEnabled: boolean } }>().policy
        .socialFeedEnabled,
    ).toBe(true);
  });

  it("rejects both opt-in and opt-out mutations for student role (read-only portal)", async () => {
    for (const socialOptIn of [true, false]) {
      const res = await app.inject({
        method: "PATCH",
        url: "/api/v1/reading/social/opt-in",
        headers: { authorization: `Bearer ${studentAToken}` },
        payload: { socialOptIn },
      });
      expect(res.statusCode).toBe(403);
    }
    const audits = await db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.actorUserId, studentAUserId),
          inArray(auditLogs.action, [
            "SOCIAL_CONSENT_GRANTED",
            "SOCIAL_CONSENT_WITHDRAWN",
          ]),
        ),
      );
    expect(audits).toEqual([]);
  });
});
