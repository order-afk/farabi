import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { PDFDocument } from "pdf-lib";
import {
  kioskOverviewDtoSchema,
  kioskSearchResponseSchema,
  kioskShelfResponseSchema,
  returnResponseSchema,
  shelfLocationDtoSchema,
  shelfPlacementResponseSchema,
} from "@farabi/shared";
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
  schoolMaterials,
  schools,
  shelfLocations,
  students,
  users,
  type FarabiDatabase,
} from "../../db/index";
import { hashPassword } from "../auth/crypto";

const TEST_ACCESS_SECRET = "test-jwt-access-secret-minimum-32-characters!!";
const TEST_REFRESH_SECRET = "test-jwt-refresh-secret-minimum-32-characters!!";
const TEST_PASSWORD = "ShelfCategoryTestPassword!2026";

describe("Shelf Categories, DOS 20 Dewey Suggestions & Kiosk Category Browsing (PG16)", () => {
  let app: FastifyInstance;
  let db: FarabiDatabase;
  let pool: pg.Pool;
  let config: ApiConfig;

  let schoolAId = "";
  let schoolBId = "";
  let unitAId = "";
  let unitBId = "";
  let adminAUserId = "";
  let librarianAUserId = "";
  let assistantAUserId = "";
  let teacherAUserId = "";
  let adminBUserId = "";
  let studentAId = "";

  const createdCatalogIds: string[] = [];

  let adminAToken = "";
  let librarianAToken = "";
  let assistantAToken = "";
  let teacherAToken = "";
  let adminBToken = "";

  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const schoolACode = `CAT-A-${suffix}`;
  const schoolBCode = `CAT-B-${suffix}`;
  const donorSecret = "Sentetik Gizli Bagisci Adi 987";

  beforeAll(async () => {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (!databaseUrl) {
      throw new Error("DATABASE_URL is required for integration tests.");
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
    });

    const client = createDbClient(databaseUrl);
    db = client.db;
    pool = client.pool;

    app = await buildApp({ config, db });
    await app.ready();

    const passwordHash = await hashPassword(TEST_PASSWORD);

    const [schoolA] = await db
      .insert(schools)
      .values({
        code: schoolACode,
        name: "Kategori Test Lisesi ŞĞİÜÖÇ A",
        city: "Düzce",
        district: "Merkez",
        kioskEnabled: true,
      })
      .returning();
    schoolAId = schoolA!.id;

    const [schoolB] = await db
      .insert(schools)
      .values({
        code: schoolBCode,
        name: "Kategori Test Lisesi B",
        city: "Düzce",
        district: "Merkez",
        kioskEnabled: true,
      })
      .returning();
    schoolBId = schoolB!.id;

    const [unitA] = await db
      .insert(libraryUnits)
      .values({ schoolId: schoolAId, name: "Ana Kütüphane", unitType: "main" })
      .returning();
    unitAId = unitA!.id;

    const [unitB] = await db
      .insert(libraryUnits)
      .values({ schoolId: schoolBId, name: "Okul B Salonu", unitType: "main" })
      .returning();
    unitBId = unitB!.id;

    const insertUser = async (
      username: string,
      fullName: string,
      schoolId: string,
      role: "school_admin" | "librarian" | "student_assistant" | "teacher",
    ) => {
      const [u] = await db
        .insert(users)
        .values({ username, passwordHash, fullName })
        .returning();
      await db.insert(memberships).values({ schoolId, userId: u!.id, role });
      const login = await app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { username, password: TEST_PASSWORD },
      });
      expect(login.statusCode).toBe(200);
      return {
        userId: u!.id,
        token: (login.json() as { accessToken: string }).accessToken,
      };
    };

    const aAdmin = await insertUser(
      `cat_admin_a_${suffix}`,
      "Admin A",
      schoolAId,
      "school_admin",
    );
    adminAUserId = aAdmin.userId;
    adminAToken = aAdmin.token;

    const aLib = await insertUser(
      `cat_lib_a_${suffix}`,
      "Librarian A",
      schoolAId,
      "librarian",
    );
    librarianAUserId = aLib.userId;
    librarianAToken = aLib.token;

    const aAst = await insertUser(
      `cat_ast_a_${suffix}`,
      "Assistant A",
      schoolAId,
      "student_assistant",
    );
    assistantAUserId = aAst.userId;
    assistantAToken = aAst.token;

    const aTch = await insertUser(
      `cat_tch_a_${suffix}`,
      "Teacher A",
      schoolAId,
      "teacher",
    );
    teacherAUserId = aTch.userId;
    teacherAToken = aTch.token;

    const bAdmin = await insertUser(
      `cat_admin_b_${suffix}`,
      "Admin B",
      schoolBId,
      "school_admin",
    );
    adminBUserId = bAdmin.userId;
    adminBToken = bAdmin.token;

    const [studentA] = await db
      .insert(students)
      .values({
        schoolId: schoolAId,
        schoolNumber: `CAT-${Math.floor(Math.random() * 90000) + 10000}`,
        firstName: "SentetikOgrenciGizli",
        lastName: "DenemeKiosk",
        grade: "10",
        section: "A",
      })
      .returning();
    studentAId = studentA!.id;
  });

  afterAll(async () => {
    try {
      const schoolIds = [schoolAId, schoolBId].filter(Boolean);
      const userIds = [
        adminAUserId,
        librarianAUserId,
        assistantAUserId,
        teacherAUserId,
        adminBUserId,
      ].filter(Boolean);
      if (schoolIds.length > 0) {
        await db.delete(auditLogs).where(inArray(auditLogs.schoolId, schoolIds));
        await db.delete(loans).where(inArray(loans.schoolId, schoolIds));
        await db.delete(copies).where(inArray(copies.schoolId, schoolIds));
        await db
          .delete(shelfLocations)
          .where(inArray(shelfLocations.schoolId, schoolIds));
        await db
          .delete(schoolMaterials)
          .where(inArray(schoolMaterials.schoolId, schoolIds));
        await db.delete(students).where(inArray(students.schoolId, schoolIds));
        await db
          .delete(libraryUnits)
          .where(inArray(libraryUnits.schoolId, schoolIds));
        await db
          .delete(refreshTokens)
          .where(inArray(refreshTokens.schoolId, schoolIds));
        await db
          .delete(memberships)
          .where(inArray(memberships.schoolId, schoolIds));
        await db.delete(schools).where(inArray(schools.id, schoolIds));
      }
      if (createdCatalogIds.length > 0) {
        await db
          .delete(catalogRecords)
          .where(inArray(catalogRecords.id, createdCatalogIds));
      }
      if (userIds.length > 0) {
        await db.delete(users).where(inArray(users.id, userIds));
      }
    } finally {
      if (app) await app.close();
      if (pool) await pool.end();
    }
  });

  it("creates, edits, bulk-edits shelf category and normalized deweyRange, rejects invalid ranges, and enforces RBAC + school isolation", async () => {
    // Initially School A has no categories in Kiosk overview
    const emptyOverview = await app.inject({
      method: "GET",
      url: `/api/v1/kiosk/${schoolACode}/overview`,
    });
    expect(emptyOverview.statusCode).toBe(200);
    expect(kioskOverviewDtoSchema.parse(emptyOverview.json()).categories).toEqual(
      [],
    );

    // 1. Create shelf with category & deweyRange normalization
    const createRes = await app.inject({
      method: "POST",
      url: "/api/v1/inventory/shelves",
      headers: { authorization: `Bearer ${librarianAToken}` },
      payload: {
        libraryUnitId: unitAId,
        code: "B1",
        label: "Üst Kat",
        category: "  Türk Edebiyatı ",
        deweyRange: " 810 - 819 , 894.35 ",
      },
    });
    expect(createRes.statusCode).toBe(201);
    const shelfB1 = shelfLocationDtoSchema.parse(createRes.json());
    expect(shelfB1.category).toBe("Türk Edebiyatı");
    expect(shelfB1.deweyRange).toBe("810-819, 894.35");

    // 2. Reject malformed Dewey range (reversed)
    const badCreate = await app.inject({
      method: "POST",
      url: "/api/v1/inventory/shelves",
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: {
        libraryUnitId: unitAId,
        code: "B9",
        category: "Hatalı",
        deweyRange: "820-810",
      },
    });
    expect(badCreate.statusCode).toBe(400);

    // 3. Single PATCH update & clear
    const createB2 = await app.inject({
      method: "POST",
      url: "/api/v1/inventory/shelves",
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: {
        libraryUnitId: unitAId,
        code: "B2",
      },
    });
    expect(createB2.statusCode).toBe(201);
    const shelfB2 = shelfLocationDtoSchema.parse(createB2.json());
    expect(shelfB2.category).toBeNull();
    expect(shelfB2.deweyRange).toBeNull();

    const patchB2 = await app.inject({
      method: "PATCH",
      url: `/api/v1/inventory/shelves/${shelfB2.id}`,
      headers: { authorization: `Bearer ${librarianAToken}` },
      payload: {
        category: "Dünya Edebiyatı",
        deweyRange: "820 - 899",
      },
    });
    expect(patchB2.statusCode).toBe(200);
    const updatedB2 = shelfLocationDtoSchema.parse(patchB2.json());
    expect(updatedB2.category).toBe("Dünya Edebiyatı");
    expect(updatedB2.deweyRange).toBe("820-899");

    // 4. Bulk edit category & deweyRange
    const createC1 = await app.inject({
      method: "POST",
      url: "/api/v1/inventory/shelves",
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: {
        libraryUnitId: unitAId,
        code: "C1",
      },
    });
    const shelfC1 = shelfLocationDtoSchema.parse(createC1.json());

    const bulkRes = await app.inject({
      method: "POST",
      url: "/api/v1/inventory/shelves/bulk",
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: {
        action: "update",
        ids: [shelfC1.id],
        changes: {
          category: "Tarih, Coğrafya & Biyografi",
          deweyRange: "900-999",
        },
      },
    });
    expect(bulkRes.statusCode).toBe(200);

    // 5. RBAC: student_assistant and teacher receive 403 on all mutations
    for (const token of [assistantAToken, teacherAToken]) {
      const r1 = await app.inject({
        method: "POST",
        url: "/api/v1/inventory/shelves",
        headers: { authorization: `Bearer ${token}` },
        payload: {
          libraryUnitId: unitAId,
          code: "FORBID1",
          category: "Din",
          deweyRange: "200-299",
        },
      });
      expect(r1.statusCode).toBe(403);

      const r2 = await app.inject({
        method: "PATCH",
        url: `/api/v1/inventory/shelves/${shelfB1.id}`,
        headers: { authorization: `Bearer ${token}` },
        payload: { category: "Değişmemeli" },
      });
      expect(r2.statusCode).toBe(403);

      const r3 = await app.inject({
        method: "POST",
        url: "/api/v1/inventory/shelves/bulk",
        headers: { authorization: `Bearer ${token}` },
        payload: {
          action: "update",
          ids: [shelfB1.id],
          changes: { category: "Değişmemeli" },
        },
      });
      expect(r3.statusCode).toBe(403);
    }

    // 6. Multi-school isolation: School B cannot patch School A's shelf or see its categories,
    // and School A Kiosk must not expose School B's shelf categories either.
    const crossPatch = await app.inject({
      method: "PATCH",
      url: `/api/v1/inventory/shelves/${shelfB1.id}`,
      headers: { authorization: `Bearer ${adminBToken}` },
      payload: { category: "Okul B Müdahalesi" },
    });
    expect(crossPatch.statusCode).toBe(404);

    const schoolBShelfRes = await app.inject({
      method: "POST",
      url: "/api/v1/inventory/shelves",
      headers: { authorization: `Bearer ${adminBToken}` },
      payload: {
        libraryUnitId: unitBId,
        code: "SB1",
        category: "Okul B Özel Bölümü",
        deweyRange: "100-199",
      },
    });
    expect(schoolBShelfRes.statusCode).toBe(201);

    const schoolBOverview = await app.inject({
      method: "GET",
      url: `/api/v1/kiosk/${schoolBCode}/overview`,
    });
    expect(schoolBOverview.statusCode).toBe(200);
    const schoolBCats = kioskOverviewDtoSchema
      .parse(schoolBOverview.json())
      .categories.map((c) => c.category);
    expect(schoolBCats).toEqual(["Okul B Özel Bölümü"]);

    const schoolAOverview = await app.inject({
      method: "GET",
      url: `/api/v1/kiosk/${schoolACode}/overview`,
    });
    expect(schoolAOverview.statusCode).toBe(200);
    const schoolACats = kioskOverviewDtoSchema
      .parse(schoolAOverview.json())
      .categories.map((c) => c.category);
    expect(schoolACats).not.toContain("Okul B Özel Bölümü");
  });

  it("generates A4 3x5 QR sticker PDF cleanly with long Turkish category names and Dewey ranges", async () => {
    const longCatRes = await app.inject({
      method: "POST",
      url: "/api/v1/inventory/shelves",
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: {
        libraryUnitId: unitAId,
        code: "T1",
        label: "Zemin Kat Doğu",
        category: "Teknoloji & Uygulamalı Bilimler — ŞĞİÜÖÇ şğiüöç",
        deweyRange: "600-699, 004.678",
      },
    });
    expect(longCatRes.statusCode).toBe(201);

    const pdfRes = await app.inject({
      method: "GET",
      url: "/api/v1/inventory/shelves/stickers-pdf?baseUrl=http://kutuphane.local",
      headers: { authorization: `Bearer ${librarianAToken}` },
    });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.headers["content-type"]).toContain("application/pdf");
    expect(pdfRes.rawPayload.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const parsedPdf = await PDFDocument.load(pdfRes.rawPayload);
    expect(parsedPdf.getPageCount()).toBeGreaterThanOrEqual(1);
  });

  it("aligns Kiosk category counts and filtering strictly with kioskCopyVisible, excludes unusable/inactive copies, exposes day-level dueDate, and leaks zero PII", async () => {
    // Create dedicated shelves:
    // - E1 (active, "Türk Edebiyatı", "810-819")
    // - E2 (INACTIVE, "Türk Edebiyatı", "810-819") -> must never count or appear
    // - F1 (active, "Temel Bilimler", "500-599")
    const createShelf = async (payload: Record<string, unknown>) => {
      const res = await app.inject({
        method: "POST",
        url: "/api/v1/inventory/shelves",
        headers: { authorization: `Bearer ${adminAToken}` },
        payload: { libraryUnitId: unitAId, ...payload },
      });
      expect(res.statusCode).toBe(201);
      return shelfLocationDtoSchema.parse(res.json());
    };

    const shelfE1 = await createShelf({
      code: "E1",
      category: "Özel Türk Romanı",
      deweyRange: "813",
    });
    const shelfE2Inactive = await createShelf({
      code: "E2",
      category: "Özel Türk Romanı",
      deweyRange: "813",
    });
    await app.inject({
      method: "PATCH",
      url: `/api/v1/inventory/shelves/${shelfE2Inactive.id}`,
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: { isActive: false },
    });
    const shelfF1 = await createShelf({
      code: "F1",
      category: "Temel Bilimler",
      deweyRange: "500-599",
    });

    const addMaterial = async (
      title: string,
      deweyCode: string,
      isLoanable = true,
    ) => {
      const [cat] = await db
        .insert(catalogRecords)
        .values({
          title,
          author: "Sentetik Yazar",
          deweyCode,
          materialType: "book",
          language: "tr",
        })
        .returning();
      createdCatalogIds.push(cat!.id);
      const [mat] = await db
        .insert(schoolMaterials)
        .values({
          schoolId: schoolAId,
          catalogRecordId: cat!.id,
          isLoanable,
        })
        .returning();
      return mat!.id;
    };

    const matAvailId = await addMaterial(
      `Kiosk Mevcut Roman ${suffix}`,
      "813.01",
    );
    const matLoanedId = await addMaterial(
      `Kiosk Odunc Roman ${suffix}`,
      "813.02",
    );
    const matScienceId = await addMaterial(
      `Kiosk Fizik Kitabı ${suffix}`,
      "530.1",
    );
    const matNonLoanableId = await addMaterial(
      `Kiosk Basvuru Sozluk ${suffix}`,
      "813.03",
      false,
    );

    const mkAsset = (tag: string) =>
      `KC-${tag}-${Math.floor(Math.random() * 90000) + 10000}`;

    // 1. Available & good copy on E1 -> VISIBLE & AVAILABLE
    await db.insert(copies).values({
      schoolId: schoolAId,
      schoolMaterialId: matAvailId,
      unitId: unitAId,
      shelfLocationId: shelfE1.id,
      assetNumber: mkAsset("AV"),
      loanStatus: "available",
      condition: "good",
      donorNote: donorSecret,
    });

    // 2. Loaned & good copy with open loan on E1 -> VISIBLE (not available), with day-level dueDate
    const [loanedCopy] = await db
      .insert(copies)
      .values({
        schoolId: schoolAId,
        schoolMaterialId: matLoanedId,
        unitId: unitAId,
        shelfLocationId: shelfE1.id,
        assetNumber: mkAsset("LN"),
        loanStatus: "loaned",
        condition: "good",
        donorNote: donorSecret,
      })
      .returning();
    await db.insert(loans).values({
      schoolId: schoolAId,
      copyId: loanedCopy!.id,
      studentId: studentAId,
      checkedOutBy: adminAUserId,
      academicYear: "2026-2027",
      dueAt: new Date("2027-03-15T14:30:00.000Z"),
    });

    // 3. Excluded copies on E1: damaged, under_repair, lost, withdrawn, reserved, deleted, non-loanable
    await db.insert(copies).values([
      {
        schoolId: schoolAId,
        schoolMaterialId: matAvailId,
        unitId: unitAId,
        shelfLocationId: shelfE1.id,
        assetNumber: mkAsset("DM"),
        loanStatus: "available",
        condition: "damaged",
      },
      {
        schoolId: schoolAId,
        schoolMaterialId: matAvailId,
        unitId: unitAId,
        shelfLocationId: shelfE1.id,
        assetNumber: mkAsset("RP"),
        loanStatus: "available",
        condition: "under_repair",
      },
      {
        schoolId: schoolAId,
        schoolMaterialId: matAvailId,
        unitId: unitAId,
        shelfLocationId: shelfE1.id,
        assetNumber: mkAsset("LS"),
        loanStatus: "lost",
        condition: "good",
      },
      {
        schoolId: schoolAId,
        schoolMaterialId: matAvailId,
        unitId: unitAId,
        shelfLocationId: shelfE1.id,
        assetNumber: mkAsset("WD"),
        loanStatus: "withdrawn",
        condition: "good",
      },
      {
        schoolId: schoolAId,
        schoolMaterialId: matAvailId,
        unitId: unitAId,
        shelfLocationId: shelfE1.id,
        assetNumber: mkAsset("RS"),
        loanStatus: "reserved",
        condition: "good",
      },
      {
        schoolId: schoolAId,
        schoolMaterialId: matAvailId,
        unitId: unitAId,
        shelfLocationId: shelfE1.id,
        assetNumber: mkAsset("DL"),
        loanStatus: "available",
        condition: "good",
        deletedAt: new Date(),
      },
      {
        schoolId: schoolAId,
        schoolMaterialId: matNonLoanableId,
        unitId: unitAId,
        shelfLocationId: shelfE1.id,
        assetNumber: mkAsset("NL"),
        loanStatus: "available",
        condition: "good",
      },
      // Copy on INACTIVE shelf E2 -> must be excluded from category count!
      {
        schoolId: schoolAId,
        schoolMaterialId: matAvailId,
        unitId: unitAId,
        shelfLocationId: shelfE2Inactive.id,
        assetNumber: mkAsset("IN"),
        loanStatus: "available",
        condition: "good",
      },
      // Good available copy on F1 (Temel Bilimler)
      {
        schoolId: schoolAId,
        schoolMaterialId: matScienceId,
        unitId: unitAId,
        shelfLocationId: shelfF1.id,
        assetNumber: mkAsset("SC"),
        loanStatus: "available",
        condition: "good",
      },
    ]);

    // Check overview category counts
    const overviewRes = await app.inject({
      method: "GET",
      url: `/api/v1/kiosk/${schoolACode}/overview`,
    });
    expect(overviewRes.statusCode).toBe(200);
    const overviewBody = overviewRes.body;
    expect(overviewBody).not.toContain(donorSecret);
    expect(overviewBody).not.toContain("SentetikOgrenciGizli");

    const overview = kioskOverviewDtoSchema.parse(overviewRes.json());
    const romanCat = overview.categories.find(
      (c) => c.category === "Özel Türk Romanı",
    );
    expect(romanCat).toEqual({
      category: "Özel Türk Romanı",
      shelfCount: 1, // E2 inactive excluded!
      bookCount: 2, // 1 available + 1 open-loaned; all 7 unusable/inactive excluded!
      availableCount: 1,
    });

    const scienceCat = overview.categories.find(
      (c) => c.category === "Temel Bilimler",
    );
    expect(scienceCat).toEqual({
      category: "Temel Bilimler",
      shelfCount: 1,
      bookCount: 1,
      availableCount: 1,
    });

    // Check category search endpoint
    const catSearchRes = await app.inject({
      method: "GET",
      url: `/api/v1/kiosk/${schoolACode}/search?category=${encodeURIComponent("Özel Türk Romanı")}`,
    });
    expect(catSearchRes.statusCode).toBe(200);
    expect(catSearchRes.body).not.toContain(donorSecret);
    expect(catSearchRes.body).not.toContain("SentetikOgrenciGizli");
    expect(catSearchRes.body).not.toContain("14:30:00");

    const catSearch = kioskSearchResponseSchema.parse(catSearchRes.json());
    expect(catSearch.total).toBe(2);
    const availItem = catSearch.items.find((i) => i.materialId === matAvailId);
    expect(availItem).toBeDefined();
    expect(availItem!.availableCopies).toBe(1);
    expect(availItem!.totalCopies).toBe(1);
    expect(availItem!.nextDueDate).toBeNull();
    expect(availItem!.shelves[0]).toMatchObject({
      code: "E1",
      category: "Özel Türk Romanı",
    });

    const loanedItem = catSearch.items.find((i) => i.materialId === matLoanedId);
    expect(loanedItem).toBeDefined();
    expect(loanedItem!.availableCopies).toBe(0);
    expect(loanedItem!.totalCopies).toBe(1);
    expect(loanedItem!.nextDueDate).toBe("2027-03-15");

    // Combinable with text search q
    const comboRes = await app.inject({
      method: "GET",
      url: `/api/v1/kiosk/${schoolACode}/search?category=${encodeURIComponent("Özel Türk Romanı")}&q=${encodeURIComponent("Mevcut Roman")}`,
    });
    expect(comboRes.statusCode).toBe(200);
    const combo = kioskSearchResponseSchema.parse(comboRes.json());
    expect(combo.total).toBe(1);
    expect(combo.items[0]!.materialId).toBe(matAvailId);

    // Shelf detail includes shelfCategory
    const shelfRes = await app.inject({
      method: "GET",
      url: `/api/v1/kiosk/${schoolACode}/search?shelf=E1`,
    });
    expect(shelfRes.statusCode).toBe(200);
    const shelfData = kioskShelfResponseSchema.parse(shelfRes.json());
    expect(shelfData.shelfCategory).toBe("Özel Türk Romanı");
    expect(shelfData.available.total).toBe(1);
    expect(shelfData.onLoan.total).toBe(1);
  });

  it("returns material deweyCode from shelf placement and suggests matching active shelf on unshelved return without mutating copy shelf", async () => {
    const [cat] = await db
      .insert(catalogRecords)
      .values({
        title: `Dewey Iade Kitabı ${suffix}`,
        author: "Sentetik Yazar",
        deweyCode: "813.01",
        materialType: "book",
        language: "tr",
      })
      .returning();
    createdCatalogIds.push(cat!.id);
    const [mat] = await db
      .insert(schoolMaterials)
      .values({
        schoolId: schoolAId,
        catalogRecordId: cat!.id,
        isLoanable: true,
      })
      .returning();

    const assetNo = `DRT-${Math.floor(Math.random() * 90000) + 10000}`;
    const [copyRow] = await db
      .insert(copies)
      .values({
        schoolId: schoolAId,
        schoolMaterialId: mat!.id,
        unitId: unitAId,
        shelfLocationId: null,
        assetNumber: assetNo,
        loanStatus: "available",
        condition: "good",
      })
      .returning();

    // Checkout then return without shelf -> suggestedShelf should pick most specific active shelf (E1: 813 over B1: 810-819)
    const checkout = await app.inject({
      method: "POST",
      url: "/api/v1/circulation/checkout",
      headers: { authorization: `Bearer ${librarianAToken}` },
      payload: { studentId: studentAId, copyId: copyRow!.id },
    });
    expect(checkout.statusCode).toBe(201);

    const ret = await app.inject({
      method: "POST",
      url: "/api/v1/circulation/return",
      headers: { authorization: `Bearer ${librarianAToken}` },
      payload: { copyId: copyRow!.id },
    });
    expect(ret.statusCode).toBe(200);
    const retData = returnResponseSchema.parse(ret.json());
    expect(retData.copy.shelfLocation).toBeNull();
    expect(retData.copy.suggestedShelf).toMatchObject({
      code: "E1",
      category: "Özel Türk Romanı",
      deweyRange: "813",
    });

    // Ensure copy.shelfLocationId was NOT silently mutated in DB
    const [rechecked] = await db
      .select({ shelfLocationId: copies.shelfLocationId })
      .from(copies)
      .where(and(eq(copies.id, copyRow!.id), eq(copies.schoolId, schoolAId)));
    expect(rechecked?.shelfLocationId).toBeNull();

    // Place onto shelf F1 via shelf-placement endpoint -> returns deweyCode so UI can suggest E1
    const [shelfF1Row] = await db
      .select({ id: shelfLocations.id })
      .from(shelfLocations)
      .where(
        and(
          eq(shelfLocations.schoolId, schoolAId),
          eq(shelfLocations.code, "F1"),
        ),
      );
    const placeRes = await app.inject({
      method: "POST",
      url: `/api/v1/inventory/shelves/${shelfF1Row!.id}/copies`,
      headers: { authorization: `Bearer ${librarianAToken}` },
      payload: { code: assetNo },
    });
    expect(placeRes.statusCode).toBe(200);
    const placed = shelfPlacementResponseSchema.parse(placeRes.json());
    expect(placed.deweyCode).toBe("813.01");
  });
});
