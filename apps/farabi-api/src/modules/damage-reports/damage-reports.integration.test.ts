import { randomBytes, randomUUID } from "node:crypto";
import {
  STUDENT_CARD_PREFIX,
  damageReportDtoSchema,
  damageReportMutationResponseSchema,
  paginatedDamageReportsResponseSchema,
} from "@farabi/shared";
import { and, desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app";
import { loadConfig } from "../../config";
import {
  auditLogs,
  catalogRecords,
  copies,
  createDbClient,
  damageReports,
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
import { loginStudentByCard } from "../auth/student-login.test-util";

const SEED_PASSWORD = process.env.SEED_DEFAULT_PASSWORD ?? "FarabiDev2026!";

describe("Damage Reports End-to-End API Integration (PostgreSQL 16)", () => {
  let app: FastifyInstance;
  let db: FarabiDatabase;
  let pool: pg.Pool;

  const suffix = randomUUID().slice(0, 8).toUpperCase();

  let schoolAId = "";
  let schoolACode = "";
  let schoolBId = "";
  let unitAId = "";
  let shelfAId = "";
  let shelfACode = "";

  let adminTokenA = "";
  let librarianTokenA = "";
  let assistantTokenA = "";
  let assistantUserIdA = "";
  let teacherTokenA = "";
  let studentTokenA = "";
  let librarianTokenB = "";
  let seededPasswordHash = "";
  let assetSeq = 0;

  async function createSchool(label: string) {
    const code = `DMG-${label}-${suffix}`;
    const [school] = await db
      .insert(schools)
      .values({
        code,
        name: `Sentetik Hasar Okulu ${label} ${suffix}`,
        city: "Düzce",
        district: "Merkez",
        kioskEnabled: true,
      })
      .returning({ id: schools.id });
    const [unit] = await db
      .insert(libraryUnits)
      .values({
        schoolId: school!.id,
        name: `Ana Kütüphane ${label}`,
        unitType: "main",
      })
      .returning({ id: libraryUnits.id });
    const shelfCode = `H${label}1`;
    const [shelf] = await db
      .insert(shelfLocations)
      .values({
        schoolId: school!.id,
        libraryUnitId: unit!.id,
        code: shelfCode,
        label: "Edebiyat",
        sortOrder: 1,
        isActive: true,
      })
      .returning({ id: shelfLocations.id });
    return {
      id: school!.id,
      code,
      unitId: unit!.id,
      shelfId: shelf!.id,
      shelfCode,
    };
  }

  async function createUserWithToken(
    schoolId: string,
    role: "school_admin" | "librarian" | "student_assistant" | "teacher" | "student",
    tag: string,
  ) {
    const username = `dmg.${tag}.${suffix.toLowerCase()}`;
    const [user] = await db
      .insert(users)
      .values({
        username,
        passwordHash: seededPasswordHash,
        fullName: `Sentetik ${tag}`,
        isActive: true,
      })
      .returning({ id: users.id });
    await db
      .insert(memberships)
      .values({ schoolId, userId: user!.id, role, isActive: true });

    if (role === "student") {
      const login = await loginStudentByCard(app, db, {
        schoolId,
        userId: user!.id,
        cardCode: "654321",
        ensureStudentRow: true,
      });
      expect(login.res.statusCode).toBe(200);
      return {
        userId: user!.id,
        token: login.accessToken,
      };
    }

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

  async function createStudent(
    schoolId: string,
    tag: string,
    isActive = true,
  ) {
    const cardToken = `${STUDENT_CARD_PREFIX}${randomBytes(20).toString("base64url")}`;
    const [stu] = await db
      .insert(students)
      .values({
        schoolId,
        schoolNumber: `DMG-${tag}-${suffix}`,
        firstName: `Sentetik${tag}`,
        lastName: "Okur",
        grade: "11",
        section: "B",
        isActive,
      })
      .returning({
        id: students.id,
        schoolNumber: students.schoolNumber,
      });
    await db
      .insert(libraryCards)
      .values({ schoolId, studentId: stu!.id, cardToken });
    return { ...stu!, cardToken };
  }

  async function createMaterialAndCopy(opts?: {
    schoolId?: string;
    unitId?: string;
    shelfLocationId?: string | null;
    title?: string;
    isLoanable?: boolean;
    loanStatus?: "available" | "loaned" | "reserved" | "lost" | "withdrawn";
    condition?: "good" | "damaged" | "under_repair";
    deletedAt?: Date | null;
  }) {
    assetSeq += 1;
    const ownerSchoolId = opts?.schoolId ?? schoolAId;
    const ownerUnitId = opts?.unitId ?? unitAId;
    const shelfLocationId =
      opts?.shelfLocationId === undefined ? shelfAId : opts.shelfLocationId;

    const [record] = await db
      .insert(catalogRecords)
      .values({
        title: opts?.title ?? `Hasar Test Kitabı ${assetSeq} ${suffix}`,
        author: "Sentetik Yazar",
        materialType: opts?.isLoanable === false ? "reference" : "book",
        language: "tr",
      })
      .returning({ id: catalogRecords.id });

    const [material] = await db
      .insert(schoolMaterials)
      .values({
        schoolId: ownerSchoolId,
        catalogRecordId: record!.id,
        isLoanable: opts?.isLoanable ?? true,
      })
      .returning({ id: schoolMaterials.id });

    const assetNumber = `DMG-${suffix}-${String(assetSeq).padStart(3, "0")}`;
    const [copy] = await db
      .insert(copies)
      .values({
        schoolId: ownerSchoolId,
        schoolMaterialId: material!.id,
        unitId: ownerUnitId,
        shelfLocationId,
        assetNumber,
        loanStatus: opts?.loanStatus ?? "available",
        condition: opts?.condition ?? "good",
        deletedAt: opts?.deletedAt ?? null,
      })
      .returning({ id: copies.id, assetNumber: copies.assetNumber });

    return {
      schoolMaterialId: material!.id,
      copyId: copy!.id,
      assetNumber: copy!.assetNumber,
    };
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
      AUTH_RATE_LIMIT_MAX: "500",
      AUTH_RATE_LIMIT_WINDOW_MS: "60000",
    });
    const client = createDbClient(config.databaseUrl);
    db = client.db;
    pool = client.pool;
    app = await buildApp({ config, db, pool, logger: false });

    const [seeded] = await db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.username, "synthetic.librarian"))
      .limit(1);
    seededPasswordHash = seeded!.passwordHash;

    const schoolA = await createSchool("A");
    schoolAId = schoolA.id;
    schoolACode = schoolA.code;
    unitAId = schoolA.unitId;
    shelfAId = schoolA.shelfId;
    shelfACode = schoolA.shelfCode;

    const schoolB = await createSchool("B");
    schoolBId = schoolB.id;

    adminTokenA = (await createUserWithToken(schoolAId, "school_admin", "adm-a")).token;
    librarianTokenA = (await createUserWithToken(schoolAId, "librarian", "lib-a")).token;
    const astA = await createUserWithToken(schoolAId, "student_assistant", "ast-a");
    assistantTokenA = astA.token;
    assistantUserIdA = astA.userId;
    teacherTokenA = (await createUserWithToken(schoolAId, "teacher", "tch-a")).token;
    studentTokenA = (await createUserWithToken(schoolAId, "student", "stu-a")).token;
    librarianTokenB = (await createUserWithToken(schoolBId, "librarian", "lib-b")).token;
  });

  afterAll(async () => {
    try {
      await app.close();
      await deleteTestSchools(db, [schoolAId, schoolBId]);
    } finally {
      await pool.end();
    }
  });

  it("1. runs full lifecycle (open -> under_repair -> repaired -> new report -> withdrawn) with atomic copy status & availability updates", async () => {
    const item = await createMaterialAndCopy({
      title: `Işık ve Gölge ${suffix}`,
    });
    const student = await createStudent(schoolAId, "LC1");

    // Initially available in catalog
    const initialMatRes = await app.inject({
      method: "GET",
      url: `/api/v1/materials/${item.schoolMaterialId}`,
      headers: { authorization: `Bearer ${librarianTokenA}` },
    });
    expect(initialMatRes.statusCode).toBe(200);
    expect(initialMatRes.json<{ availableCopies: number }>().availableCopies).toBe(1);

    // Create damage report by lowercase assetNumber
    const createRes = await app.inject({
      method: "POST",
      url: "/api/v1/damage-reports",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        assetNumber: item.assetNumber.toLowerCase(),
        severity: "moderate",
        damageType: "spine_binding",
        description: "Sırt cildi açılmış, onarım bekliyor.",
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = damageReportMutationResponseSchema.parse(createRes.json());
    expect(created.report.status).toBe("open");
    expect(created.report.copyCondition).toBe("damaged");
    expect(created.report.copyLoanStatus).toBe("available");
    expect(created.promotedReservation).toBeNull();

    // Checkout is blocked & availableCopies dropped to 0
    const blockedCheckout = await app.inject({
      method: "POST",
      url: "/api/v1/circulation/checkout",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: { studentId: student.id, copyId: item.copyId },
    });
    expect(blockedCheckout.statusCode).toBe(409);
    expect(blockedCheckout.json<{ error: { code: string } }>().error.code).toBe(
      "COPY_UNAVAILABLE",
    );

    const damagedMatRes = await app.inject({
      method: "GET",
      url: `/api/v1/materials/${item.schoolMaterialId}`,
      headers: { authorization: `Bearer ${librarianTokenA}` },
    });
    expect(damagedMatRes.json<{ availableCopies: number }>().availableCopies).toBe(0);

    // List + filter + Turkish case-insensitive search (IŞIK matches Işık)
    const searchRes = await app.inject({
      method: "GET",
      url: `/api/v1/damage-reports?status=open&severity=moderate&damageType=spine_binding&q=${encodeURIComponent("ışık")}`,
      headers: { authorization: `Bearer ${adminTokenA}` },
    });
    expect(searchRes.statusCode).toBe(200);
    const listData = paginatedDamageReportsResponseSchema.parse(searchRes.json());
    expect(listData.items.some((r) => r.id === created.report.id)).toBe(true);
    expect(listData.summary.openCount).toBeGreaterThanOrEqual(1);

    // Inspect detail
    const detailRes = await app.inject({
      method: "GET",
      url: `/api/v1/damage-reports/${created.report.id}`,
      headers: { authorization: `Bearer ${librarianTokenA}` },
    });
    expect(detailRes.statusCode).toBe(200);
    expect(damageReportDtoSchema.parse(detailRes.json()).id).toBe(created.report.id);

    // Transition open -> under_repair
    const repairStartRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/damage-reports/${created.report.id}`,
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        status: "under_repair",
        resolutionNotes: "Cilt atölyesine teslim edildi.",
      },
    });
    expect(repairStartRes.statusCode).toBe(200);
    const inRepair = damageReportMutationResponseSchema.parse(
      repairStartRes.json(),
    );
    expect(inRepair.report.status).toBe("under_repair");
    expect(inRepair.report.copyCondition).toBe("under_repair");
    expect(inRepair.report.resolvedAt).toBeNull();

    // Still unborrowable while under_repair
    const blockedInRepair = await app.inject({
      method: "POST",
      url: "/api/v1/circulation/checkout",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: { studentId: student.id, copyId: item.copyId },
    });
    expect(blockedInRepair.statusCode).toBe(409);

    // Resolve under_repair -> repaired (copy returns to good/available)
    const repairedRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/damage-reports/${created.report.id}`,
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        status: "repaired",
        resolutionNotes: "Ciltleme tamamlandı, rafa hazır.",
      },
    });
    expect(repairedRes.statusCode).toBe(200);
    const repaired = damageReportMutationResponseSchema.parse(repairedRes.json());
    expect(repaired.report.status).toBe("repaired");
    expect(repaired.report.copyCondition).toBe("good");
    expect(repaired.report.copyLoanStatus).toBe("available");
    expect(repaired.report.resolvedAt).not.toBeNull();
    expect(repaired.report.resolvedByName).toBeTruthy();

    // Available count restored to 1
    const restoredMatRes = await app.inject({
      method: "GET",
      url: `/api/v1/materials/${item.schoolMaterialId}`,
      headers: { authorization: `Bearer ${librarianTokenA}` },
    });
    expect(restoredMatRes.json<{ availableCopies: number }>().availableCopies).toBe(1);

    // Already resolved report cannot be modified again -> 409
    const mutateClosedRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/damage-reports/${created.report.id}`,
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        status: "withdrawn",
        resolutionNotes: "Tekrar kapatma denemesi",
      },
    });
    expect(mutateClosedRes.statusCode).toBe(409);
    expect(mutateClosedRes.json<{ error: { code: string } }>().error.code).toBe(
      "DAMAGE_REPORT_ALREADY_RESOLVED",
    );

    // Subsequent new damage report on same copy succeeds and resolves to withdrawn
    const secondCreate = await app.inject({
      method: "POST",
      url: "/api/v1/damage-reports",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        copyId: item.copyId,
        severity: "severe",
        damageType: "water_damage",
        description: "Yoğun su hasarı nedeniyle sayfalar yapışmış.",
      },
    });
    expect(secondCreate.statusCode).toBe(201);
    const secondReportId = secondCreate.json<{ report: { id: string } }>().report.id;

    const withdrawRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/damage-reports/${secondReportId}`,
      headers: { authorization: `Bearer ${adminTokenA}` },
      payload: {
        status: "withdrawn",
        resolutionNotes: "Okunamaz durumda olduğu için demirbaştan ayıklandı.",
      },
    });
    expect(withdrawRes.statusCode).toBe(200);
    const withdrawn = damageReportMutationResponseSchema.parse(withdrawRes.json());
    expect(withdrawn.report.status).toBe("withdrawn");
    expect(withdrawn.report.copyLoanStatus).toBe("withdrawn");
    expect(withdrawn.report.copyCondition).toBe("damaged");
    expect(withdrawn.report.copyDeletedAt).toBeNull(); // Soft history preserved, not hard-deleted

    // Withdrawn copy cannot be checked out
    const checkoutWithdrawn = await app.inject({
      method: "POST",
      url: "/api/v1/circulation/checkout",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: { studentId: student.id, copyId: item.copyId },
    });
    expect(checkoutWithdrawn.statusCode).toBe(409);

    // Audit log trail exists
    const logs = await db
      .select({ action: auditLogs.action })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.schoolId, schoolAId),
          eq(auditLogs.entityType, "damage_report"),
        ),
      )
      .orderBy(desc(auditLogs.createdAt));
    const actions = logs.map((l) => l.action);
    expect(actions).toContain("DAMAGE_REPORT_CREATED");
    expect(actions).toContain("DAMAGE_REPORT_UPDATED");
    expect(actions).toContain("DAMAGE_REPORT_RESOLVED");
  });

  it("2. respects FIFO reservation queue when repairing a copy, and leaves queue untouched when withdrawing or repairing non-loanable titles", async () => {
    // 2a. Loanable title with waiting reservations (inactive first, then active1, then active2)
    const book = await createMaterialAndCopy({
      title: `Rezerve Onarım Kitabı ${suffix}`,
    });
    const inactiveStu = await createStudent(schoolAId, "RES-INACT", false);
    const activeStu1 = await createStudent(schoolAId, "RES-1", true);
    const activeStu2 = await createStudent(schoolAId, "RES-2", true);
    const outsider = await createStudent(schoolAId, "RES-OUT", true);

    const openRes = await app.inject({
      method: "POST",
      url: "/api/v1/damage-reports",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        copyId: book.copyId,
        severity: "minor",
        damageType: "cover_damage",
        description: "Ön kapak köşesi yırtık.",
      },
    });
    expect(openRes.statusCode).toBe(201);
    const reportId = openRes.json<{ report: { id: string } }>().report.id;

    // Queue reservations while the only copy is damaged
    await db.insert(reservations).values([
      {
        schoolId: schoolAId,
        schoolMaterialId: book.schoolMaterialId,
        studentId: inactiveStu.id,
        queuePosition: 1,
        status: "waiting",
        createdAt: new Date(Date.now() - 30_000),
      },
      {
        schoolId: schoolAId,
        schoolMaterialId: book.schoolMaterialId,
        studentId: activeStu1.id,
        queuePosition: 2,
        status: "waiting",
        createdAt: new Date(Date.now() - 20_000),
      },
      {
        schoolId: schoolAId,
        schoolMaterialId: book.schoolMaterialId,
        studentId: activeStu2.id,
        queuePosition: 3,
        status: "waiting",
        createdAt: new Date(Date.now() - 10_000),
      },
    ]);

    const repairRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/damage-reports/${reportId}`,
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        status: "repaired",
        resolutionNotes: "Kapak sağlamlaştırıldı.",
      },
    });
    expect(repairRes.statusCode).toBe(200);
    const repaired = damageReportMutationResponseSchema.parse(repairRes.json());
    expect(repaired.report.copyLoanStatus).toBe("reserved");
    expect(repaired.report.copyCondition).toBe("good");
    expect(repaired.promotedReservation?.studentId).toBe(activeStu1.id);
    expect(repaired.promotedReservation?.assignedCopyId).toBe(book.copyId);
    expect(repaired.promotedReservation?.status).toBe("ready");

    // Outsider cannot check out reserved copy
    const outsiderTry = await app.inject({
      method: "POST",
      url: "/api/v1/circulation/checkout",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: { studentId: outsider.id, copyId: book.copyId },
    });
    expect(outsiderTry.statusCode).toBe(409);
    expect(outsiderTry.json<{ error: { code: string } }>().error.code).toBe(
      "COPY_RESERVED_FOR_ANOTHER",
    );

    // 2b. Withdrawing a damaged copy does NOT promote waiting reservation
    const withdrawBook = await createMaterialAndCopy({
      title: `Rezerve Ayıklama Kitabı ${suffix}`,
    });
    const openW = await app.inject({
      method: "POST",
      url: "/api/v1/damage-reports",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        copyId: withdrawBook.copyId,
        severity: "severe",
        damageType: "missing_pages",
        description: "Son 30 sayfa tamamen eksik.",
      },
    });
    const wReportId = openW.json<{ report: { id: string } }>().report.id;
    await db.insert(reservations).values({
      schoolId: schoolAId,
      schoolMaterialId: withdrawBook.schoolMaterialId,
      studentId: activeStu2.id,
      queuePosition: 1,
      status: "waiting",
    });

    const wRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/damage-reports/${wReportId}`,
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        status: "withdrawn",
        resolutionNotes: "Eksik sayfalar nedeniyle ayıklandı.",
      },
    });
    expect(wRes.statusCode).toBe(200);
    expect(wRes.json<{ promotedReservation: unknown }>().promotedReservation).toBeNull();
    const [stillWaiting] = await db
      .select({ status: reservations.status })
      .from(reservations)
      .where(
        and(
          eq(reservations.schoolId, schoolAId),
          eq(reservations.schoolMaterialId, withdrawBook.schoolMaterialId),
        ),
      );
    expect(stillWaiting?.status).toBe("waiting");
  });

  it("3. enforces invalid transition guards, duplicate active report prevention (concurrent), and active-loan withdrawal protection", async () => {
    const stu = await createStudent(schoolAId, "GRD");

    // 3a. Cannot open damage report on loaned, reserved, lost, or withdrawn copies
    const loanedCopy = await createMaterialAndCopy({ title: `Ödünçte ${suffix}` });
    const checkoutRes = await app.inject({
      method: "POST",
      url: "/api/v1/circulation/checkout",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: { studentId: stu.id, copyId: loanedCopy.copyId },
    });
    expect(checkoutRes.statusCode).toBe(201);

    const onLoanAttempt = await app.inject({
      method: "POST",
      url: "/api/v1/damage-reports",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        copyId: loanedCopy.copyId,
        severity: "minor",
        description: "Ödünçte iken hasar kaydı denemesi.",
      },
    });
    expect(onLoanAttempt.statusCode).toBe(409);
    expect(onLoanAttempt.json<{ error: { code: string } }>().error.code).toBe(
      "COPY_ON_LOAN",
    );

    const reservedCopy = await createMaterialAndCopy({ loanStatus: "reserved" });
    const reservedAttempt = await app.inject({
      method: "POST",
      url: "/api/v1/damage-reports",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        copyId: reservedCopy.copyId,
        severity: "minor",
        description: "Rezerve kopya denemesi.",
      },
    });
    expect(reservedAttempt.statusCode).toBe(409);
    expect(reservedAttempt.json<{ error: { code: string } }>().error.code).toBe(
      "COPY_RESERVED",
    );

    const lostCopy = await createMaterialAndCopy({ loanStatus: "lost" });
    const lostAttempt = await app.inject({
      method: "POST",
      url: "/api/v1/damage-reports",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        copyId: lostCopy.copyId,
        severity: "minor",
        description: "Kayıp kopya denemesi.",
      },
    });
    expect(lostAttempt.statusCode).toBe(409);
    expect(lostAttempt.json<{ error: { code: string } }>().error.code).toBe(
      "COPY_LOST",
    );

    const withdrawnCopy = await createMaterialAndCopy({ loanStatus: "withdrawn" });
    const withdrawnAttempt = await app.inject({
      method: "POST",
      url: "/api/v1/damage-reports",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        copyId: withdrawnCopy.copyId,
        severity: "minor",
        description: "Ayıklanmış kopya denemesi.",
      },
    });
    expect(withdrawnAttempt.statusCode).toBe(409);
    expect(withdrawnAttempt.json<{ error: { code: string } }>().error.code).toBe(
      "COPY_ALREADY_WITHDRAWN",
    );

    // 3b. Concurrent duplicate open damage report on same copy -> exactly one 201 and one 409
    const raceCopy = await createMaterialAndCopy({ title: `Yarış Kopya ${suffix}` });
    const [r1, r2] = await Promise.all([
      app.inject({
        method: "POST",
        url: "/api/v1/damage-reports",
        headers: { authorization: `Bearer ${librarianTokenA}` },
        payload: {
          copyId: raceCopy.copyId,
          severity: "moderate",
          description: "İlk eşzamanlı hasar kaydı.",
        },
      }),
      app.inject({
        method: "POST",
        url: "/api/v1/damage-reports",
        headers: { authorization: `Bearer ${librarianTokenA}` },
        payload: {
          copyId: raceCopy.copyId,
          severity: "moderate",
          description: "İkinci eşzamanlı hasar kaydı.",
        },
      }),
    ]);
    const codes = [r1.statusCode, r2.statusCode].sort();
    expect(codes).toEqual([201, 409]);

    const openRaceId = (r1.statusCode === 201 ? r1 : r2).json<{
      report: { id: string };
    }>().report.id;

    // 3c. Defensive guard: cannot withdraw a copy that has an unclosed loan row in DB
    const [injectedLoan] = await db
      .insert(loans)
      .values({
        schoolId: schoolAId,
        copyId: raceCopy.copyId,
        studentId: stu.id,
        checkedOutBy: assistantUserIdA,
        academicYear: "2026-2027",
        dueAt: new Date(Date.now() + 7 * 86_400_000),
      })
      .returning({ id: loans.id });

    const withdrawWithOpenLoan = await app.inject({
      method: "PATCH",
      url: `/api/v1/damage-reports/${openRaceId}`,
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        status: "withdrawn",
        resolutionNotes: "Açık ödünç varken ayıklama engellenmeli.",
      },
    });
    expect(withdrawWithOpenLoan.statusCode).toBe(409);
    expect(
      withdrawWithOpenLoan.json<{ error: { code: string } }>().error.code,
    ).toBe("COPY_ON_LOAN");

    // Clean up injected open loan row
    await db
      .update(loans)
      .set({ returnedAt: new Date() })
      .where(eq(loans.id, injectedLoan!.id));
  });

  it("4. connects circulation desk damaged/under_repair returns atomically while preserving student_assistant privacy", async () => {
    const stu = await createStudent(schoolAId, "RET");

    // 4a. Good return creates zero damage reports
    const goodBook = await createMaterialAndCopy({ title: `Sağlam İade ${suffix}` });
    await app.inject({
      method: "POST",
      url: "/api/v1/circulation/checkout",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: { studentId: stu.id, copyId: goodBook.copyId },
    });
    const goodReturn = await app.inject({
      method: "POST",
      url: "/api/v1/circulation/return",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: { copyId: goodBook.copyId, condition: "good" },
    });
    expect(goodReturn.statusCode).toBe(200);
    expect(goodReturn.json<{ damageReportId?: string | null }>().damageReportId).toBeNull();

    const goodReports = await db
      .select({ id: damageReports.id })
      .from(damageReports)
      .where(eq(damageReports.copyId, goodBook.copyId));
    expect(goodReports).toHaveLength(0);

    // 4b. Damaged return by librarian creates open damage report and returns damageReportId
    const damagedBook = await createMaterialAndCopy({ title: `Hasarlı İade ${suffix}` });
    await app.inject({
      method: "POST",
      url: "/api/v1/circulation/checkout",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: { studentId: stu.id, copyId: damagedBook.copyId },
    });
    const dmgReturn = await app.inject({
      method: "POST",
      url: "/api/v1/circulation/return",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        copyId: damagedBook.copyId,
        condition: "damaged",
        notes: "İade sırasında sayfada yırtık görüldü.",
      },
    });
    expect(dmgReturn.statusCode).toBe(200);
    const dmgReturnBody = dmgReturn.json<{
      copy: { condition: string; loanStatus: string };
      damageReportId: string | null;
    }>();
    expect(dmgReturnBody.copy.condition).toBe("damaged");
    expect(dmgReturnBody.damageReportId).toBeTruthy();

    const [createdFromReturn] = await db
      .select()
      .from(damageReports)
      .where(eq(damageReports.id, dmgReturnBody.damageReportId!));
    expect(createdFromReturn?.status).toBe("open");
    expect(createdFromReturn?.description).toBe(
      "İade sırasında sayfada yırtık görüldü.",
    );

    // 4c. Under-repair return by student_assistant creates under_repair damage report, omits damageReportId & PII
    const repairBook = await createMaterialAndCopy({ title: `Nöbetçi İade ${suffix}` });
    await app.inject({
      method: "POST",
      url: "/api/v1/circulation/checkout",
      headers: { authorization: `Bearer ${assistantTokenA}` },
      payload: { studentId: stu.id, assetNumber: repairBook.assetNumber },
    });
    const astReturn = await app.inject({
      method: "POST",
      url: "/api/v1/circulation/return",
      headers: { authorization: `Bearer ${assistantTokenA}` },
      payload: {
        assetNumber: repairBook.assetNumber,
        condition: "under_repair",
      },
    });
    expect(astReturn.statusCode).toBe(200);
    const astBody = astReturn.json<Record<string, unknown>>();
    expect(astBody).not.toHaveProperty("damageReportId");
    expect(astReturn.body).not.toContain(stu.schoolNumber);

    const [astDamageRow] = await db
      .select()
      .from(damageReports)
      .where(eq(damageReports.copyId, repairBook.copyId));
    expect(astDamageRow?.status).toBe("under_repair");
    expect(astDamageRow?.reportedBy).toBe(assistantUserIdA);
  });

  it("5. enforces strict RBAC (403 for student_assistant, teacher, student) and cross-school isolation", async () => {
    const copyA = await createMaterialAndCopy({ title: `İzolasyon Kitabı ${suffix}` });
    const createA = await app.inject({
      method: "POST",
      url: "/api/v1/damage-reports",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        copyId: copyA.copyId,
        severity: "moderate",
        description: "Okul A gizli hasar notu.",
      },
    });
    expect(createA.statusCode).toBe(201);
    const reportAId = createA.json<{ report: { id: string } }>().report.id;

    // Restricted roles get 403 on every damage-reports route
    for (const token of [assistantTokenA, teacherTokenA, studentTokenA]) {
      const checks = await Promise.all([
        app.inject({
          method: "GET",
          url: "/api/v1/damage-reports",
          headers: { authorization: `Bearer ${token}` },
        }),
        app.inject({
          method: "POST",
          url: "/api/v1/damage-reports",
          headers: { authorization: `Bearer ${token}` },
          payload: {
            copyId: copyA.copyId,
            severity: "minor",
            description: "Yetkisiz bildirim.",
          },
        }),
        app.inject({
          method: "GET",
          url: `/api/v1/damage-reports/${reportAId}`,
          headers: { authorization: `Bearer ${token}` },
        }),
        app.inject({
          method: "PATCH",
          url: `/api/v1/damage-reports/${reportAId}`,
          headers: { authorization: `Bearer ${token}` },
          payload: { status: "under_repair" },
        }),
        app.inject({
          method: "GET",
          url: "/api/v1/damage-reports/report/pdf",
          headers: { authorization: `Bearer ${token}` },
        }),
      ]);
      for (const res of checks) {
        expect(res.statusCode).toBe(403);
      }
    }

    // Cross-school isolation: School B librarian cannot read, create on, or update School A's records
    const listB = await app.inject({
      method: "GET",
      url: "/api/v1/damage-reports",
      headers: { authorization: `Bearer ${librarianTokenB}` },
    });
    expect(listB.statusCode).toBe(200);
    expect(listB.json<{ items: unknown[] }>().items).toEqual([]);

    const getFromB = await app.inject({
      method: "GET",
      url: `/api/v1/damage-reports/${reportAId}`,
      headers: { authorization: `Bearer ${librarianTokenB}` },
    });
    expect(getFromB.statusCode).toBe(404);

    const patchFromB = await app.inject({
      method: "PATCH",
      url: `/api/v1/damage-reports/${reportAId}`,
      headers: { authorization: `Bearer ${librarianTokenB}` },
      payload: { status: "under_repair" },
    });
    expect(patchFromB.statusCode).toBe(404);

    const createCrossSchool = await app.inject({
      method: "POST",
      url: "/api/v1/damage-reports",
      headers: { authorization: `Bearer ${librarianTokenB}` },
      payload: {
        copyId: copyA.copyId,
        severity: "minor",
        description: "Başka okulun kopyasına hasar açma denemesi.",
      },
    });
    expect(createCrossSchool.statusCode).toBe(404);
  });

  it("6. excludes damaged, under_repair, and withdrawn copies from Kiosk counts (kioskCopyVisible) and leaks zero internal notes to Kiosk/Student views", async () => {
    const secretDamageNote = `GIZLI-HASAR-NOTU-${suffix}`;
    const secretResolveNote = `GIZLI-COZUM-NOTU-${suffix}`;
    const title = `Kiosk Hasar Kitabı ${suffix}`;
    const book = await createMaterialAndCopy({ title });

    const checkKioskCounts = async (
      expectedAvailable: number,
      expectedTotal: number,
    ) => {
      const searchRes = await app.inject({
        method: "GET",
        url: `/api/v1/kiosk/${schoolACode}/search?q=${encodeURIComponent(title)}`,
      });
      expect(searchRes.statusCode).toBe(200);
      const searchJson = searchRes.json<{
        items: Array<{ availableCopies: number; totalCopies: number }>;
      }>();
      expect(searchJson.items).toHaveLength(1);
      expect(searchJson.items[0]!.availableCopies).toBe(expectedAvailable);
      expect(searchJson.items[0]!.totalCopies).toBe(expectedTotal);
      expect(searchRes.body).not.toContain(secretDamageNote);
      expect(searchRes.body).not.toContain(secretResolveNote);

      const shelfRes = await app.inject({
        method: "GET",
        url: `/api/v1/kiosk/${schoolACode}/search?shelf=${shelfACode}&q=${encodeURIComponent(title)}`,
      });
      expect(shelfRes.statusCode).toBe(200);
      const shelfJson = shelfRes.json<{
        available: { total: number };
        onLoan: { total: number };
      }>();
      expect(shelfJson.available.total).toBe(expectedAvailable);
      expect(shelfJson.onLoan.total).toBe(0);
      expect(shelfRes.body).not.toContain(secretDamageNote);
      expect(shelfRes.body).not.toContain(secretResolveNote);
    };

    // Baseline: 1 available, 1 total on Kiosk
    await checkKioskCounts(1, 1);

    // Open damage report (damaged) -> Kiosk 0/0, asset search excluded
    const openRes = await app.inject({
      method: "POST",
      url: "/api/v1/damage-reports",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        copyId: book.copyId,
        severity: "moderate",
        damageType: "torn_pages",
        description: secretDamageNote,
      },
    });
    expect(openRes.statusCode).toBe(201);
    const reportId = openRes.json<{ report: { id: string } }>().report.id;
    await checkKioskCounts(0, 0);

    const kioskAssetSearch = await app.inject({
      method: "GET",
      url: `/api/v1/kiosk/${schoolACode}/search?q=${encodeURIComponent(book.assetNumber)}`,
    });
    expect(kioskAssetSearch.json<{ items: unknown[] }>().items).toHaveLength(0);

    // Student catalog detail also sees 0 available and zero internal damage notes
    const studentMatRes = await app.inject({
      method: "GET",
      url: `/api/v1/materials/${book.schoolMaterialId}`,
      headers: { authorization: `Bearer ${studentTokenA}` },
    });
    expect(studentMatRes.statusCode).toBe(200);
    expect(studentMatRes.json<{ availableCopies: number }>().availableCopies).toBe(0);
    expect(studentMatRes.body).not.toContain(secretDamageNote);

    // Move to under_repair -> Kiosk remains 0/0
    await app.inject({
      method: "PATCH",
      url: `/api/v1/damage-reports/${reportId}`,
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: { status: "under_repair" },
    });
    await checkKioskCounts(0, 0);

    // Repair -> Kiosk returns to 1/1 without leaking resolution notes
    await app.inject({
      method: "PATCH",
      url: `/api/v1/damage-reports/${reportId}`,
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: { status: "repaired", resolutionNotes: secretResolveNote },
    });
    await checkKioskCounts(1, 1);

    // Open second report and withdraw -> Kiosk returns to 0/0 permanently
    const open2 = await app.inject({
      method: "POST",
      url: "/api/v1/damage-reports",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        copyId: book.copyId,
        severity: "severe",
        description: secretDamageNote,
      },
    });
    const report2Id = open2.json<{ report: { id: string } }>().report.id;
    await app.inject({
      method: "PATCH",
      url: `/api/v1/damage-reports/${report2Id}`,
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: { status: "withdrawn", resolutionNotes: secretResolveNote },
    });
    await checkKioskCounts(0, 0);
  });

  it("7. generates a UTF-8 Turkish PDF summary and records DAMAGE_REPORT_PDF_EXPORTED audit log", async () => {
    const pdfRes = await app.inject({
      method: "GET",
      url: "/api/v1/damage-reports/report/pdf?status=withdrawn",
      headers: { authorization: `Bearer ${adminTokenA}` },
    });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.headers["content-type"]).toBe("application/pdf");
    expect(pdfRes.headers["content-disposition"]).toMatch(
      /filename="farabi-hasar-ozeti-\d{4}-\d{2}-\d{2}\.pdf"/,
    );
    expect(pdfRes.rawPayload.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const [audit] = await db
      .select({ action: auditLogs.action })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.schoolId, schoolAId),
          eq(auditLogs.action, "DAMAGE_REPORT_PDF_EXPORTED"),
        ),
      )
      .limit(1);
    expect(audit?.action).toBe("DAMAGE_REPORT_PDF_EXPORTED");
  });
});
