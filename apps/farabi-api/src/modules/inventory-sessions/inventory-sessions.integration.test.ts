import { randomBytes, randomUUID } from "node:crypto";
import { STUDENT_CARD_PREFIX } from "@farabi/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app";
import { loadConfig } from "../../config";
import {
  catalogRecords,
  copies,
  createDbClient,
  inventoryScans,
  libraryCards,
  libraryUnits,
  loans,
  memberships,
  reservations,
  schoolMaterials,
  schools,
  shelfLocations,
  students,
  users,
  type FarabiDatabase,
} from "../../db/index";
import { deleteTestSchools } from "../../db/school-cleanup.test-util";

const SEED_PASSWORD = process.env.SEED_DEFAULT_PASSWORD ?? "FarabiDev2026!";

describe("inventory_sessions end-to-end workflow (PostgreSQL 16)", () => {
  let app: FastifyInstance;
  let db: FarabiDatabase;
  let pool: pg.Pool;

  const suffix = randomUUID().slice(0, 8).toUpperCase();

  let schoolAId = "";
  let schoolBId = "";
  let unitAId = "";
  let unitBId = "";
  let shelfA1Id = "";
  let shelfA2Id = "";
  let adminTokenA = "";
  let librarianTokenA = "";
  let assistantTokenA = "";
  let teacherTokenA = "";
  let studentTokenA = "";
  let librarianTokenB = "";
  let studentAId = "";
  let studentAUserId = "";
  let librarianAUserId = "";
  let assetSeq = 0;

  async function createSchool(label: string) {
    const [school] = await db
      .insert(schools)
      .values({
        code: `INV-${label}-${suffix}`,
        name: `Sentetik Sayım Okulu ${label} ${suffix}`,
        city: "Düzce",
        district: "Merkez",
        kioskEnabled: true,
      })
      .returning({ id: schools.id });
    const [unit] = await db
      .insert(libraryUnits)
      .values({ schoolId: school!.id, name: `Ana Kütüphane ${label}`, unitType: "main" })
      .returning({ id: libraryUnits.id });
    return { schoolId: school!.id, unitId: unit!.id };
  }

  async function createUser(
    schoolId: string,
    role: "school_admin" | "librarian" | "student_assistant" | "teacher" | "student",
    label: string,
  ) {
    const [seeded] = await db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.username, "synthetic.librarian"))
      .limit(1);
    const username = `inv.${label}.${suffix.toLowerCase()}`;
    const [user] = await db
      .insert(users)
      .values({
        username,
        passwordHash: seeded!.passwordHash,
        fullName: `Sentetik ${label}`,
      })
      .returning({ id: users.id });
    await db.insert(memberships).values({ schoolId, userId: user!.id, role });
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { username, password: SEED_PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    return {
      userId: user!.id,
      token: res.json<{ accessToken: string }>().accessToken,
    };
  }

  async function createCopy(params: {
    schoolId: string;
    unitId: string;
    shelfLocationId: string | null;
    title?: string;
    loanStatus?: "available" | "loaned" | "lost" | "withdrawn" | "reserved";
    condition?: "good" | "damaged" | "under_repair";
    assetNumber?: string;
  }) {
    assetSeq += 1;
    const [record] = await db
      .insert(catalogRecords)
      .values({
        title: params.title ?? `Sayım Kitabı ${assetSeq} ${suffix}`,
        author: "Sentetik Yazar",
        materialType: "book",
        language: "tr",
      })
      .returning({ id: catalogRecords.id });
    const [material] = await db
      .insert(schoolMaterials)
      .values({
        schoolId: params.schoolId,
        catalogRecordId: record!.id,
        isLoanable: true,
      })
      .returning({ id: schoolMaterials.id });
    const [copy] = await db
      .insert(copies)
      .values({
        schoolId: params.schoolId,
        schoolMaterialId: material!.id,
        unitId: params.unitId,
        shelfLocationId: params.shelfLocationId,
        assetNumber: params.assetNumber ?? `INV-${suffix}-${String(assetSeq).padStart(3, "0")}`,
        loanStatus: params.loanStatus ?? "available",
        condition: params.condition ?? "good",
      })
      .returning({ id: copies.id, assetNumber: copies.assetNumber });
    return { ...copy!, schoolMaterialId: material!.id };
  }

  function authHeaders(token: string) {
    return { authorization: `Bearer ${token}` };
  }

  beforeAll(async () => {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (!databaseUrl) {
      throw new Error("DATABASE_URL is required to run integration tests.");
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
    const client = createDbClient(config.databaseUrl);
    db = client.db;
    pool = client.pool;
    app = await buildApp({ config, db, pool, logger: false });

    const a = await createSchool("A");
    schoolAId = a.schoolId;
    unitAId = a.unitId;
    const b = await createSchool("B");
    schoolBId = b.schoolId;
    unitBId = b.unitId;

    const [s1] = await db
      .insert(shelfLocations)
      .values({ schoolId: schoolAId, libraryUnitId: unitAId, code: "A1", label: "Edebiyat" })
      .returning({ id: shelfLocations.id });
    const [s2] = await db
      .insert(shelfLocations)
      .values({ schoolId: schoolAId, libraryUnitId: unitAId, code: "A2", label: "Tarih" })
      .returning({ id: shelfLocations.id });
    shelfA1Id = s1!.id;
    shelfA2Id = s2!.id;

    adminTokenA = (await createUser(schoolAId, "school_admin", "admin-a")).token;
    const libA = await createUser(schoolAId, "librarian", "lib-a");
    librarianTokenA = libA.token;
    librarianAUserId = libA.userId;
    assistantTokenA = (await createUser(schoolAId, "student_assistant", "ast-a")).token;
    teacherTokenA = (await createUser(schoolAId, "teacher", "tch-a")).token;
    const stuUserA = await db
      .insert(users)
      .values({
        username: `inv.stu-a.${suffix.toLowerCase()}`,
        passwordHash: (
          await db
            .select({ passwordHash: users.passwordHash })
            .from(users)
            .where(eq(users.username, "synthetic.librarian"))
            .limit(1)
        )[0]!.passwordHash,
        fullName: "Sentetik Öğrenci",
      })
      .returning({ id: users.id });
    studentAUserId = stuUserA[0]!.id;
    await db.insert(memberships).values({
      schoolId: schoolAId,
      userId: studentAUserId,
      role: "student",
    });

    const issuedAt = new Date();
    const { hashStudentCardCode, signAccessToken } = await import(
      "../auth/crypto"
    );
    const cardCodeHash = await hashStudentCardCode("123456");
    const [stuRow] = await db
      .insert(students)
      .values({
        schoolId: schoolAId,
        userId: studentAUserId,
        schoolNumber: `INV-S-${suffix}`,
        firstName: "Sentetik",
        lastName: "Öğrenci",
        grade: "10",
        section: "A",
        cardCodeHash,
        cardCodeIssuedAt: issuedAt,
      })
      .returning({ id: students.id });
    studentAId = stuRow!.id;
    await db.insert(libraryCards).values({
      schoolId: schoolAId,
      studentId: studentAId,
      cardToken: `${STUDENT_CARD_PREFIX}${randomBytes(24).toString("base64url")}`,
    });
    studentTokenA = await signAccessToken(
      {
        userId: studentAUserId,
        schoolId: schoolAId,
        role: "student",
        cardCodeIssuedAt: issuedAt.toISOString(),
      },
      config.jwtAccessSecret,
    );
    librarianTokenB = (await createUser(schoolBId, "librarian", "lib-b")).token;
  });

  afterAll(async () => {
    try {
      await app.close();
      await deleteTestSchools(db, [schoolAId, schoolBId]);
    } finally {
      await pool.end();
    }
  });

  it("enforces RBAC: 403 for student_assistant, teacher, and student on all inventory session endpoints", async () => {
    const id = randomUUID();
    const endpoints: Array<{ method: "GET" | "POST" | "PATCH"; url: string; payload?: object }> = [
      { method: "GET", url: "/api/v1/inventory/sessions" },
      { method: "POST", url: "/api/v1/inventory/sessions", payload: {} },
      { method: "GET", url: `/api/v1/inventory/sessions/${id}` },
      { method: "PATCH", url: `/api/v1/inventory/sessions/${id}`, payload: { action: "pause" } },
      { method: "POST", url: `/api/v1/inventory/sessions/${id}/scans`, payload: { code: "FRB-1" } },
      { method: "GET", url: `/api/v1/inventory/sessions/${id}/scans` },
      { method: "GET", url: `/api/v1/inventory/sessions/${id}/missing` },
      { method: "POST", url: `/api/v1/inventory/sessions/${id}/reconcile/mark-lost`, payload: { copyIds: [id] } },
      { method: "POST", url: `/api/v1/inventory/sessions/${id}/reconcile/move-to-shelf`, payload: { copyIds: [id] } },
      { method: "POST", url: `/api/v1/inventory/sessions/${id}/reconcile/restore-found`, payload: { copyIds: [id] } },
      { method: "GET", url: `/api/v1/inventory/sessions/${id}/report/pdf` },
    ];

    for (const token of [assistantTokenA, teacherTokenA, studentTokenA]) {
      for (const ep of endpoints) {
        const res = await app.inject({
          method: ep.method,
          url: ep.url,
          headers: authHeaders(token),
          ...(ep.payload ? { payload: ep.payload } : {}),
        });
        expect(res.statusCode, `${ep.method} ${ep.url}`).toBe(403);
      }
    }
  });

  it("counts as missing only the books that were not scanned, also once the session is closed", async () => {
    const [shelf] = await db
      .insert(shelfLocations)
      .values({ schoolId: schoolAId, libraryUnitId: unitAId, code: "C1", label: "Eksik Sayacı" })
      .returning({ id: shelfLocations.id });
    const onShelf = { schoolId: schoolAId, unitId: unitAId, shelfLocationId: shelf!.id };
    const scanned = [await createCopy(onShelf), await createCopy(onShelf)];
    const notScanned = await createCopy(onShelf);
    await createCopy({ ...onShelf, loanStatus: "loaned" });

    const createRes = await app.inject({
      method: "POST",
      url: "/api/v1/inventory/sessions",
      headers: authHeaders(librarianTokenA),
      payload: { shelfLocationId: shelf!.id },
    });
    expect(createRes.statusCode).toBe(201);
    const sessionUrl = `/api/v1/inventory/sessions/${createRes.json<{ id: string }>().id}`;

    for (const copy of scanned) {
      const scanRes = await app.inject({
        method: "POST",
        url: `${sessionUrl}/scans`,
        headers: authHeaders(librarianTokenA),
        payload: { code: copy.assetNumber },
      });
      expect(scanRes.json().scan.result).toBe("found");
    }

    const counts = { expectedCount: 3, foundCount: 2, missingCount: 1, onLoanCount: 1 };
    const openRes = await app.inject({
      method: "GET",
      url: sessionUrl,
      headers: authHeaders(librarianTokenA),
    });
    expect(openRes.json().summary).toMatchObject(counts);

    const missingRes = await app.inject({
      method: "GET",
      url: `${sessionUrl}/missing`,
      headers: authHeaders(librarianTokenA),
    });
    expect(
      missingRes.json<{ items: Array<{ copyId: string }> }>().items.map((item) => item.copyId),
    ).toEqual([notScanned.id]);

    // Closing the session stores the summary; the PDF report prints the stored one.
    const closeRes = await app.inject({
      method: "PATCH",
      url: sessionUrl,
      headers: authHeaders(librarianTokenA),
      payload: { action: "complete" },
    });
    expect(closeRes.statusCode).toBe(200);
    expect(closeRes.json().summary).toMatchObject(counts);
  });

  it("handles full shelf-scoped lifecycle, Turkish-Q scanning, discrepancy detection, explicit reconciliation, kiosk visibility, cross-school isolation, and PDF report", async () => {
    const expectedFound = await createCopy({
      schoolId: schoolAId,
      unitId: unitAId,
      shelfLocationId: shelfA1Id,
      title: "Türkçe Arama Denemesi IŞIK",
    });
    const expectedMissing = await createCopy({
      schoolId: schoolAId,
      unitId: unitAId,
      shelfLocationId: shelfA1Id,
      title: "Kayıp Adayı Kitap",
    });
    const onLoanCopy = await createCopy({
      schoolId: schoolAId,
      unitId: unitAId,
      shelfLocationId: shelfA1Id,
      loanStatus: "loaned",
    });
    await db.insert(loans).values({
      schoolId: schoolAId,
      copyId: onLoanCopy.id,
      studentId: studentAId,
      checkedOutBy: librarianAUserId,
      academicYear: "2026-2027",
      dueAt: new Date(Date.now() + 7 * 86_400_000),
    });
    const misplacedCopy = await createCopy({
      schoolId: schoolAId,
      unitId: unitAId,
      shelfLocationId: shelfA2Id,
    });
    const lostCopy = await createCopy({
      schoolId: schoolAId,
      unitId: unitAId,
      shelfLocationId: shelfA1Id,
      loanStatus: "lost",
    });
    await db.insert(reservations).values({
      schoolId: schoolAId,
      schoolMaterialId: lostCopy.schoolMaterialId,
      studentId: studentAId,
      queuePosition: 1,
      status: "waiting",
    });
    const foreignCopy = await createCopy({
      schoolId: schoolBId,
      unitId: unitBId,
      shelfLocationId: null,
    });

    // 1. Start shelf-scoped session on A1
    const createRes = await app.inject({
      method: "POST",
      url: "/api/v1/inventory/sessions",
      headers: authHeaders(librarianTokenA),
      payload: {
        title: "A1 Raf Sayımı",
        shelfLocationId: shelfA1Id,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const session = createRes.json<{ id: string; status: string; scopeLabel: string }>();
    expect(session.status).toBe("in_progress");
    expect(session.scopeLabel).toContain("A1");

    // Cross-school denial: School B cannot read or mutate School A's session
    const crossGet = await app.inject({
      method: "GET",
      url: `/api/v1/inventory/sessions/${session.id}`,
      headers: authHeaders(librarianTokenB),
    });
    expect(crossGet.statusCode).toBe(404);

    // 2. Scan matched copy using Turkish-Q `*` separator instead of `-`
    const turkishQCode = expectedFound.assetNumber.replace(/-/g, "*");
    const foundRes = await app.inject({
      method: "POST",
      url: `/api/v1/inventory/sessions/${session.id}/scans`,
      headers: authHeaders(adminTokenA),
      payload: { code: turkishQCode },
    });
    expect(foundRes.statusCode).toBe(201);
    expect(foundRes.json().scan.result).toBe("found");
    expect(foundRes.json().scan.scannedCode).toBe(expectedFound.assetNumber);

    // Duplicate scan
    const dupRes = await app.inject({
      method: "POST",
      url: `/api/v1/inventory/sessions/${session.id}/scans`,
      headers: authHeaders(librarianTokenA),
      payload: { code: expectedFound.assetNumber },
    });
    expect(dupRes.statusCode).toBe(201);
    expect(dupRes.json().scan.result).toBe("duplicate");

    // Misplaced copy (belongs to A2)
    const misRes = await app.inject({
      method: "POST",
      url: `/api/v1/inventory/sessions/${session.id}/scans`,
      headers: authHeaders(librarianTokenA),
      payload: { code: misplacedCopy.assetNumber },
    });
    expect(misRes.statusCode).toBe(201);
    expect(misRes.json().scan.result).toBe("misplaced");

    // Currently on loan (unexpected_status)
    const loanRes = await app.inject({
      method: "POST",
      url: `/api/v1/inventory/sessions/${session.id}/scans`,
      headers: authHeaders(librarianTokenA),
      payload: { code: onLoanCopy.assetNumber },
    });
    expect(loanRes.statusCode).toBe(201);
    expect(loanRes.json().scan.result).toBe("unexpected_status");
    expect(loanRes.json().scan.feedbackMessage).toContain("Ödünçte");

    // Previously lost copy found on shelf (unexpected_status)
    const lostScanRes = await app.inject({
      method: "POST",
      url: `/api/v1/inventory/sessions/${session.id}/scans`,
      headers: authHeaders(librarianTokenA),
      payload: { code: lostCopy.assetNumber },
    });
    expect(lostScanRes.statusCode).toBe(201);
    expect(lostScanRes.json().scan.result).toBe("unexpected_status");

    // Foreign school copy appears as unregistered (zero leakage)
    const foreignRes = await app.inject({
      method: "POST",
      url: `/api/v1/inventory/sessions/${session.id}/scans`,
      headers: authHeaders(librarianTokenA),
      payload: { code: foreignCopy.assetNumber },
    });
    expect(foreignRes.statusCode).toBe(201);
    expect(foreignRes.json().scan.result).toBe("unregistered");

    // Reject ISBN and 11-digit potential T.C. Kimlik without persisting
    const isbnRes = await app.inject({
      method: "POST",
      url: `/api/v1/inventory/sessions/${session.id}/scans`,
      headers: authHeaders(librarianTokenA),
      payload: { code: "9789750719387" },
    });
    expect(isbnRes.statusCode).toBe(422);

    const elevenDigitRes = await app.inject({
      method: "POST",
      url: `/api/v1/inventory/sessions/${session.id}/scans`,
      headers: authHeaders(librarianTokenA),
      payload: { code: "12345678901" },
    });
    expect(elevenDigitRes.statusCode).toBe(422);
    expect(elevenDigitRes.body).not.toContain("12345678901");

    const storedSensitive = await db
      .select({ id: inventoryScans.id })
      .from(inventoryScans)
      .where(
        and(
          eq(inventoryScans.sessionId, session.id),
          eq(inventoryScans.scannedCode, "12345678901"),
        ),
      );
    expect(storedSensitive).toHaveLength(0);

    // 3. Pause blocks scans (409); resume re-enables
    const pauseRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/inventory/sessions/${session.id}`,
      headers: authHeaders(librarianTokenA),
      payload: { action: "pause" },
    });
    expect(pauseRes.statusCode).toBe(200);
    expect(pauseRes.json().status).toBe("paused");

    const scanWhilePaused = await app.inject({
      method: "POST",
      url: `/api/v1/inventory/sessions/${session.id}/scans`,
      headers: authHeaders(librarianTokenA),
      payload: { code: "UNKNOWN-999" },
    });
    expect(scanWhilePaused.statusCode).toBe(409);

    const resumeRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/inventory/sessions/${session.id}`,
      headers: authHeaders(librarianTokenA),
      payload: { action: "resume" },
    });
    expect(resumeRes.statusCode).toBe(200);
    expect(resumeRes.json().status).toBe("in_progress");

    // 4. Missing list contains expectedMissing only (excludes found, onLoan, lost)
    const missingRes = await app.inject({
      method: "GET",
      url: `/api/v1/inventory/sessions/${session.id}/missing`,
      headers: authHeaders(librarianTokenA),
    });
    expect(missingRes.statusCode).toBe(200);
    const missingIds = missingRes.json<{ items: Array<{ copyId: string }> }>().items.map((i) => i.copyId);
    expect(missingIds).toContain(expectedMissing.id);
    expect(missingIds).not.toContain(expectedFound.id);
    expect(missingIds).not.toContain(onLoanCopy.id);
    expect(missingIds).not.toContain(lostCopy.id);

    // 5. Explicit reconciliation: mark missing lost & skip on-loan copy
    const markLostRes = await app.inject({
      method: "POST",
      url: `/api/v1/inventory/sessions/${session.id}/reconcile/mark-lost`,
      headers: authHeaders(librarianTokenA),
      payload: { copyIds: [expectedMissing.id, onLoanCopy.id] },
    });
    expect(markLostRes.statusCode).toBe(200);
    expect(markLostRes.json().updatedIds).toEqual([expectedMissing.id]);
    expect(markLostRes.json().skipped).toHaveLength(1);

    // Verify kioskCopyVisible alignment: expectedMissing is now excluded from public kiosk
    const kioskRes = await app.inject({
      method: "GET",
      url: `/api/v1/kiosk/INV-A-${suffix}/search?shelf=A1`,
    });
    expect(kioskRes.statusCode).toBe(200);
    const kioskBody = kioskRes.json<{ available: { items: Array<{ title: string }> } }>();
    expect(kioskBody.available.items.map((i) => i.title)).not.toContain("Kayıp Adayı Kitap");

    // Explicit reconciliation: move misplaced copy to A1
    const moveRes = await app.inject({
      method: "POST",
      url: `/api/v1/inventory/sessions/${session.id}/reconcile/move-to-shelf`,
      headers: authHeaders(librarianTokenA),
      payload: { copyIds: [misplacedCopy.id] },
    });
    expect(moveRes.statusCode).toBe(200);
    expect(moveRes.json().updatedIds).toEqual([misplacedCopy.id]);

    // Explicit reconciliation: restore lost copy -> advances FIFO reservation queue to 'ready'
    const restoreRes = await app.inject({
      method: "POST",
      url: `/api/v1/inventory/sessions/${session.id}/reconcile/restore-found`,
      headers: authHeaders(librarianTokenA),
      payload: { copyIds: [lostCopy.id] },
    });
    expect(restoreRes.statusCode).toBe(200);
    expect(restoreRes.json().updatedIds).toEqual([lostCopy.id]);

    const [promoted] = await db
      .select({ status: reservations.status })
      .from(reservations)
      .where(
        and(
          eq(reservations.schoolId, schoolAId),
          eq(reservations.schoolMaterialId, lostCopy.schoolMaterialId),
        ),
      );
    expect(promoted?.status).toBe("ready");

    // 6. Complete session (freezes summary, rejects future scans with 409)
    const completeRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/inventory/sessions/${session.id}`,
      headers: authHeaders(librarianTokenA),
      payload: { action: "complete" },
    });
    expect(completeRes.statusCode).toBe(200);
    expect(completeRes.json().status).toBe("completed");

    const scanAfterClose = await app.inject({
      method: "POST",
      url: `/api/v1/inventory/sessions/${session.id}/scans`,
      headers: authHeaders(librarianTokenA),
      payload: { code: expectedFound.assetNumber },
    });
    expect(scanAfterClose.statusCode).toBe(409);

    // 7. PDF report returns valid UTF-8 Turkish PDF
    const pdfRes = await app.inject({
      method: "GET",
      url: `/api/v1/inventory/sessions/${session.id}/report/pdf`,
      headers: authHeaders(librarianTokenA),
    });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.headers["content-type"]).toContain("application/pdf");
    expect(pdfRes.rawPayload.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });
});
