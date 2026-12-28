import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { PDFDocument } from "pdf-lib";
import type pg from "pg";
import writeXlsxFile, { type Row } from "write-excel-file/node";
import type {
  BarcodeLookupResponse,
  BulkDeactivateStudentsResponse,
  StudentImportCommitResponse,
  StudentImportPreviewResponse,
} from "@farabi/shared";
import { buildApp } from "../../app";
import { loadConfig } from "../../config";
import {
  auditLogs,
  catalogRecords,
  copies,
  createDbClient,
  libraryCards,
  libraryUnits,
  loans,
  memberships,
  refreshTokens,
  schoolMaterials,
  schools,
  students,
  users,
  type FarabiDatabase,
} from "../../db/index";
import { hashPassword } from "../auth/crypto";
import { loginStudentByCard } from "../auth/student-login.test-util";

const TEST_ACCESS_SECRET = "test-jwt-access-secret-minimum-32-characters!!";
const TEST_REFRESH_SECRET = "test-jwt-refresh-secret-minimum-32-characters!!";
const PASSWORD = "FarabiCardsWorkflow2026!";
const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// Minimal valid 1x1 PNG (67 bytes) for school logo embedding test
const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
// Minimal valid RIFF/WEBP header for WebP graceful fallback test
const TINY_WEBP_DATA_URL =
  "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";

function buildMultipartPayload(
  filename: string,
  contentType: string,
  content: Buffer,
): { payload: Buffer; boundary: string } {
  const boundary = `----FarabiCardFlowBoundary${Date.now()}`;
  const header = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
      `Content-Type: ${contentType}\r\n\r\n`,
    "utf8",
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
  return {
    payload: Buffer.concat([header, content, footer]),
    boundary,
  };
}

async function buildXlsxBuffer(
  headers: readonly string[],
  dataRows: readonly (readonly string[])[],
): Promise<Buffer> {
  const headerRow: Row = headers.map((h) => ({ value: h, type: String }));
  const rows: Row[] = dataRows.map((r) =>
    r.map((cell) => ({ value: cell, type: String })),
  );
  return writeXlsxFile([headerRow, ...rows], {
    sheet: "Öğrenci Listesi",
  }).toBuffer();
}

describe("PR 1 Student Library Card Workflow Integration (PostgreSQL 16)", () => {
  let app: FastifyInstance;
  let db: FarabiDatabase;
  let pool: pg.Pool;

  let schoolAId: string;
  let schoolBId: string;
  let unitAId: string;
  let copyAId: string;
  let copyAssetA: string;
  let stdCopyAssetA: string;

  let adminTokenA: string;
  let librarianTokenA: string;
  let assistantTokenA: string;
  let teacherTokenA: string;
  let studentTokenA: string;
  let librarianTokenB: string;

  const createdUserIds: string[] = [];
  const createdCatalogIds: string[] = [];
  const suffix = randomBytes(4).toString("hex").toUpperCase();

  async function loginAs(username: string): Promise<string> {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { username, password: PASSWORD },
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

    const config = loadConfig({
      NODE_ENV: "test",
      DATABASE_URL: databaseUrl,
      JWT_ACCESS_SECRET: TEST_ACCESS_SECRET,
      JWT_REFRESH_SECRET: TEST_REFRESH_SECRET,
      CORS_ORIGINS: "http://localhost:5173",
      API_PORT: "3000",
      AUTH_RATE_LIMIT_MAX: "500",
      AUTH_RATE_LIMIT_WINDOW_MS: "60000",
    });

    const client = createDbClient(config.databaseUrl);
    db = client.db;
    pool = client.pool;

    app = await buildApp({ config, db, pool, logger: false });
    await app.ready();

    const [schoolA] = await db
      .insert(schools)
      .values({
        code: `CARD-A-${suffix}`,
        name: `Sentetik Kart Okulu A ${suffix}`,
        city: "Düzce",
        district: "Merkez",
        logoDataUrl: TINY_PNG_DATA_URL,
      })
      .returning({ id: schools.id });
    schoolAId = schoolA!.id;

    const [schoolB] = await db
      .insert(schools)
      .values({
        code: `CARD-B-${suffix}`,
        name: `Sentetik Kart Okulu B ${suffix}`,
        city: "Düzce",
        district: "Merkez",
        logoDataUrl: TINY_WEBP_DATA_URL,
      })
      .returning({ id: schools.id });
    schoolBId = schoolB!.id;

    const [unitA] = await db
      .insert(libraryUnits)
      .values({ schoolId: schoolAId, name: "Ana Kütüphane" })
      .returning({ id: libraryUnits.id });
    unitAId = unitA!.id;

    const passwordHash = await hashPassword(PASSWORD);
    const makeAccount = async (
      schoolId: string,
      role: "school_admin" | "librarian" | "student_assistant" | "teacher" | "student",
      label: string,
    ) => {
      const username = `cw.${label}.${suffix.toLowerCase()}`;
      const [u] = await db
        .insert(users)
        .values({ username, passwordHash, fullName: `Sentetik ${label}` })
        .returning({ id: users.id });
      createdUserIds.push(u!.id);
      await db.insert(memberships).values({
        schoolId,
        userId: u!.id,
        role,
        isActive: true,
      });
      if (role === "student") {
        return (
          await loginStudentByCard(app, db, {
            schoolId,
            userId: u!.id,
            ensureStudentRow: true,
          })
        ).accessToken;
      }
      return loginAs(username);
    };

    adminTokenA = await makeAccount(schoolAId, "school_admin", "admin");
    librarianTokenA = await makeAccount(schoolAId, "librarian", "lib");
    assistantTokenA = await makeAccount(
      schoolAId,
      "student_assistant",
      "asst",
    );
    teacherTokenA = await makeAccount(schoolAId, "teacher", "tchr");
    // Place the RBAC-only student in School B so School A contains only the 3 imported rows.
    studentTokenA = await makeAccount(schoolBId, "student", "stu");
    librarianTokenB = await makeAccount(schoolBId, "librarian", "libb");

    // Seed two copies in School A: one normal FRB copy and one legacy STD-prefixed copy
    const [catalog] = await db
      .insert(catalogRecords)
      .values({ title: `Sentetik Kart Test Kitabı ${suffix}` })
      .returning({ id: catalogRecords.id });
    createdCatalogIds.push(catalog!.id);

    const [material] = await db
      .insert(schoolMaterials)
      .values({
        schoolId: schoolAId,
        catalogRecordId: catalog!.id,
        isLoanable: true,
      })
      .returning({ id: schoolMaterials.id });

    copyAssetA = `FRB-CW-${suffix}`;
    stdCopyAssetA = `STDLEGACY${suffix}`;

    const [copyA] = await db
      .insert(copies)
      .values({
        schoolId: schoolAId,
        schoolMaterialId: material!.id,
        unitId: unitAId,
        assetNumber: copyAssetA,
      })
      .returning({ id: copies.id });
    copyAId = copyA!.id;

    await db.insert(copies).values({
      schoolId: schoolAId,
      schoolMaterialId: material!.id,
      unitId: unitAId,
      assetNumber: stdCopyAssetA,
    });
  });

  afterAll(async () => {
    try {
      for (const sid of [schoolAId, schoolBId]) {
        if (!sid) continue;
        await db.delete(loans).where(eq(loans.schoolId, sid));
        await db.delete(libraryCards).where(eq(libraryCards.schoolId, sid));
        await db.delete(students).where(eq(students.schoolId, sid));
        await db.delete(copies).where(eq(copies.schoolId, sid));
        await db.delete(schoolMaterials).where(eq(schoolMaterials.schoolId, sid));
        await db.delete(libraryUnits).where(eq(libraryUnits.schoolId, sid));
        await db.delete(auditLogs).where(eq(auditLogs.schoolId, sid));
        await db.delete(refreshTokens).where(eq(refreshTokens.schoolId, sid));
        await db.delete(memberships).where(eq(memberships.schoolId, sid));
        await db.delete(schools).where(eq(schools.id, sid));
      }
      if (createdCatalogIds.length > 0) {
        await db
          .delete(catalogRecords)
          .where(inArray(catalogRecords.id, createdCatalogIds));
      }
      if (createdUserIds.length > 0) {
        await db.delete(users).where(inArray(users.id, createdUserIds));
      }
    } finally {
      await app?.close();
      await pool?.end();
    }
  });

  it("enforces DB check constraints on card_barcode and card_code_hash/card_code_issued_at", async () => {
    await expect(
      db.insert(students).values({
        schoolId: schoolAId,
        schoolNumber: `CHK-BAD1-${suffix}`,
        firstName: "Sentetik",
        lastName: "Hatalı",
        grade: "9",
        section: "A",
        cardBarcode: "std-lowercase",
      }),
    ).rejects.toThrow();

    await expect(
      db.insert(students).values({
        schoolId: schoolAId,
        schoolNumber: `CHK-BAD2-${suffix}`,
        firstName: "Sentetik",
        lastName: "Hatalı",
        grade: "9",
        section: "A",
        cardCodeHash: "scrypt$16384$8$1$00$00",
        cardCodeIssuedAt: null,
      }),
    ).rejects.toThrow();
  });

  it("enforces strict RBAC: only school_admin and librarian can call bulk-deactivate and cards/issue-pdf", async () => {
    for (const deniedToken of [studentTokenA, teacherTokenA, assistantTokenA]) {
      const issueRes = await app.inject({
        method: "POST",
        url: "/api/v1/students/cards/issue-pdf",
        headers: { authorization: `Bearer ${deniedToken}` },
        payload: { mode: "unissued" },
      });
      expect(issueRes.statusCode).toBe(403);

      const deactRes = await app.inject({
        method: "POST",
        url: "/api/v1/students/bulk-deactivate",
        headers: { authorization: `Bearer ${deniedToken}` },
        payload: { gradeSection: "12/A" },
      });
      expect(deactRes.statusCode).toBe(403);
    }
  });

  it("imports e-Okul flexible Excel, issues A4 2x5 vector PDF with scrypt PINs, preserves card_code_hash & loans on re-import, rotates safely on reprint, and supports STD barcode lookup", async () => {
    // 1. Flexible e-Okul Excel upload: Öğrenci No + Ad Soyad + split Sınıf + Şube
    const xlsx1 = await buildXlsxBuffer(
      ["Öğrenci No", "Ad Soyad", "Sınıf", "Şube"],
      [
        ["1001", "Zeynep Çağla Demir", "9", "A"],
        ["2026-101", "Mert Gökhan Şahin", "9", "A"],
        ["2026101", "Elif İrem Aydın", "9", "A"], // Normalizes to same STD2026101 base -> deterministic collision suffix!
      ],
    );
    const { payload: p1, boundary: b1 } = buildMultipartPayload(
      "eokul.xlsx",
      XLSX_MIME,
      xlsx1,
    );
    const prev1Res = await app.inject({
      method: "POST",
      url: "/api/v1/students/import/preview",
      headers: {
        authorization: `Bearer ${librarianTokenA}`,
        "content-type": `multipart/form-data; boundary=${b1}`,
      },
      payload: p1,
    });
    expect(prev1Res.statusCode).toBe(200);
    const prev1 = prev1Res.json<StudentImportPreviewResponse>();
    expect(prev1.createCount).toBe(3);
    expect(prev1.invalidCount).toBe(0);

    const commit1Res = await app.inject({
      method: "POST",
      url: "/api/v1/students/import/commit",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        issueCardsForNew: false,
        rows: prev1.rows.map((r) => ({
          schoolNumber: r.schoolNumber,
          firstName: r.firstName,
          lastName: r.lastName,
          gradeSection: r.gradeSection,
        })),
      },
    });
    expect(commit1Res.statusCode).toBe(200);
    expect(commit1Res.json<StudentImportCommitResponse>().createdCount).toBe(3);

    // Card code stays unissued (NULL) on creation/import
    const importedBefore = await db
      .select({
        id: students.id,
        schoolNumber: students.schoolNumber,
        cardCodeHash: students.cardCodeHash,
        cardBarcode: students.cardBarcode,
      })
      .from(students)
      .where(eq(students.schoolId, schoolAId));
    expect(importedBefore).toHaveLength(3);
    for (const s of importedBefore) {
      expect(s.cardCodeHash).toBeNull();
      expect(s.cardBarcode).toBeNull();
    }

    // 2. Issue & download A4 2x5 PDF for all unissued active students (school_admin allowed too!)
    const issuePdfRes = await app.inject({
      method: "POST",
      url: "/api/v1/students/cards/issue-pdf",
      headers: { authorization: `Bearer ${adminTokenA}` },
      payload: { mode: "unissued" },
    });
    expect(issuePdfRes.statusCode).toBe(200);
    expect(issuePdfRes.headers["content-type"]).toBe("application/pdf");
    expect(issuePdfRes.headers["cache-control"]).toBe("no-store");
    expect(issuePdfRes.rawPayload.subarray(0, 5).toString("ascii")).toBe(
      "%PDF-",
    );
    const pdfDoc1 = await PDFDocument.load(issuePdfRes.rawPayload);
    expect(pdfDoc1.getPageCount()).toBe(1);

    const afterIssue = await db
      .select({
        id: students.id,
        schoolNumber: students.schoolNumber,
        cardCodeHash: students.cardCodeHash,
        cardCodeIssuedAt: students.cardCodeIssuedAt,
        cardBarcode: students.cardBarcode,
      })
      .from(students)
      .where(eq(students.schoolId, schoolAId));

    const stu1001 = afterIssue.find((s) => s.schoolNumber === "1001")!;
    const stuHyphen = afterIssue.find((s) => s.schoolNumber === "2026-101")!;
    const stuPlain = afterIssue.find((s) => s.schoolNumber === "2026101")!;

    expect(stu1001.cardBarcode).toBe("STD1001");
    expect(stuHyphen.cardBarcode).toMatch(/^STD[A-Z0-9]+$/);
    expect(stuPlain.cardBarcode).toMatch(/^STD[A-Z0-9]+$/);
    expect(stuHyphen.cardBarcode).not.toBe(stuPlain.cardBarcode);

    for (const s of afterIssue) {
      expect(s.cardCodeHash).toMatch(
        /^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{64}$/,
      );
      expect(s.cardCodeIssuedAt).not.toBeNull();
    }

    const originalHash1001 = stu1001.cardCodeHash!;

    // 3. Checkout a book to student 1001, then re-import Excel promoting 9/A -> 10/B
    const checkoutRes = await app.inject({
      method: "POST",
      url: "/api/v1/circulation/checkout",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: { studentId: stu1001.id, copyId: copyAId },
    });
    expect(checkoutRes.statusCode).toBe(201);

    const xlsx2 = await buildXlsxBuffer(
      ["Okul No", "Ad", "Soyad", "Sınıf", "Şube"],
      [["1001", "Zeynep Çağla", "Demir", "10", "B"]],
    );
    const { payload: p2, boundary: b2 } = buildMultipartPayload(
      "promote.xlsx",
      XLSX_MIME,
      xlsx2,
    );
    const prev2Res = await app.inject({
      method: "POST",
      url: "/api/v1/students/import/preview",
      headers: {
        authorization: `Bearer ${librarianTokenA}`,
        "content-type": `multipart/form-data; boundary=${b2}`,
      },
      payload: p2,
    });
    expect(prev2Res.statusCode).toBe(200);
    const prev2 = prev2Res.json<StudentImportPreviewResponse>();
    expect(prev2.updateCount).toBe(1);

    const commit2Res = await app.inject({
      method: "POST",
      url: "/api/v1/students/import/commit",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        rows: prev2.rows.map((r) => ({
          schoolNumber: r.schoolNumber,
          firstName: r.firstName,
          lastName: r.lastName,
          gradeSection: r.gradeSection,
        })),
      },
    });
    expect(commit2Res.statusCode).toBe(200);
    expect(commit2Res.json<StudentImportCommitResponse>().updatedCount).toBe(1);

    // Verify card_code_hash, card_barcode, AND active loan were preserved untouched
    const [stu1001AfterPromote] = await db
      .select({
        grade: students.grade,
        section: students.section,
        cardCodeHash: students.cardCodeHash,
        cardBarcode: students.cardBarcode,
      })
      .from(students)
      .where(eq(students.id, stu1001.id));
    expect(stu1001AfterPromote?.grade).toBe("10");
    expect(stu1001AfterPromote?.section).toBe("B");
    expect(stu1001AfterPromote?.cardCodeHash).toBe(originalHash1001);
    expect(stu1001AfterPromote?.cardBarcode).toBe("STD1001");

    // 4. Reprint without confirmReprint -> 409 CARD_CODE_REPRINT_CONFIRMATION_REQUIRED
    const reprintGuardRes = await app.inject({
      method: "POST",
      url: "/api/v1/students/cards/issue-pdf",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: { mode: "selected", studentIds: [stu1001.id] },
    });
    expect(reprintGuardRes.statusCode).toBe(409);
    const guardBody = reprintGuardRes.json<{
      error: { code: string; details?: { alreadyIssuedCount?: number } };
    }>();
    expect(guardBody.error.code).toBe("CARD_CODE_REPRINT_CONFIRMATION_REQUIRED");
    expect(guardBody.error.details?.alreadyIssuedCount).toBe(1);

    // Hash did NOT change when guard rejected
    const [stillOriginal] = await db
      .select({ cardCodeHash: students.cardCodeHash })
      .from(students)
      .where(eq(students.id, stu1001.id));
    expect(stillOriginal?.cardCodeHash).toBe(originalHash1001);

    // 5. Reprint WITH confirmReprint: true -> rotates hash and returns valid %PDF-
    const reprintOkRes = await app.inject({
      method: "POST",
      url: "/api/v1/students/cards/issue-pdf",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: {
        mode: "selected",
        studentIds: [stu1001.id],
        confirmReprint: true,
      },
    });
    expect(reprintOkRes.statusCode).toBe(200);
    expect(reprintOkRes.rawPayload.subarray(0, 5).toString("ascii")).toBe(
      "%PDF-",
    );

    const [rotatedRow] = await db
      .select({
        cardCodeHash: students.cardCodeHash,
        cardBarcode: students.cardBarcode,
      })
      .from(students)
      .where(eq(students.id, stu1001.id));
    expect(rotatedRow?.cardCodeHash).not.toBe(originalHash1001);
    expect(rotatedRow?.cardBarcode).toBe("STD1001");

    // 6. Circulation desk POST /api/v1/barcode/lookup by STD1001 (staff + student_assistant)
    const lookupLibRes = await app.inject({
      method: "POST",
      url: "/api/v1/barcode/lookup",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: { code: "STD1001" },
    });
    expect(lookupLibRes.statusCode).toBe(200);
    const lookupLib = lookupLibRes.json<BarcodeLookupResponse>();
    expect(lookupLib.kind).toBe("STUDENT_CARD");
    if (lookupLib.kind === "STUDENT_CARD") {
      expect(lookupLib.student.id).toBe(stu1001.id);
      expect(lookupLib.student.schoolNumber).toBe("1001");
      expect(lookupLib.student.fullName).toBe("Zeynep Çağla Demir");
    }

    const lookupAsstRes = await app.inject({
      method: "POST",
      url: "/api/v1/barcode/lookup",
      headers: { authorization: `Bearer ${assistantTokenA}` },
      payload: { code: "STD1001" },
    });
    expect(lookupAsstRes.statusCode).toBe(200);
    expect(lookupAsstRes.json<BarcodeLookupResponse>().kind).toBe(
      "STUDENT_CARD",
    );

    // Unmatched STD... falls back to legacy copies.asset_number
    const lookupLegacyCopyRes = await app.inject({
      method: "POST",
      url: "/api/v1/barcode/lookup",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: { code: stdCopyAssetA },
    });
    expect(lookupLegacyCopyRes.statusCode).toBe(200);
    const legacyCopy = lookupLegacyCopyRes.json<BarcodeLookupResponse>();
    expect(legacyCopy.kind).toBe("ASSET_CODE");
    if (legacyCopy.kind === "ASSET_CODE") {
      expect(legacyCopy.copy?.assetNumber).toBe(stdCopyAssetA);
    }

    // Tenant isolation: School B cannot resolve School A's STD1001
    const crossLookupRes = await app.inject({
      method: "POST",
      url: "/api/v1/barcode/lookup",
      headers: { authorization: `Bearer ${librarianTokenB}` },
      payload: { code: "STD1001" },
    });
    expect(crossLookupRes.statusCode).toBe(200);
    expect(crossLookupRes.json<BarcodeLookupResponse>().kind).toBe("ASSET_CODE");

    // 7. Bulk class deactivation safeguard: blocked while student 1001 in 10/B has open loan
    const deactBlockedRes = await app.inject({
      method: "POST",
      url: "/api/v1/students/bulk-deactivate",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: { gradeSection: "10/B" },
    });
    expect(deactBlockedRes.statusCode).toBe(409);
    expect(
      deactBlockedRes.json<{ error: { code: string } }>().error.code,
    ).toBe("STUDENT_HAS_ACTIVE_LOANS");

    // Return book and deactivate 10/B cleanly in a single transaction
    const returnRes = await app.inject({
      method: "POST",
      url: "/api/v1/circulation/return",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: { copyId: copyAId },
    });
    expect(returnRes.statusCode).toBe(200);

    const deactOkRes = await app.inject({
      method: "POST",
      url: "/api/v1/students/bulk-deactivate",
      headers: { authorization: `Bearer ${librarianTokenA}` },
      payload: { gradeSection: "10/B" },
    });
    expect(deactOkRes.statusCode).toBe(200);
    const deactBody = deactOkRes.json<BulkDeactivateStudentsResponse>();
    expect(deactBody.deactivatedCount).toBe(1);

    // Student is soft-deactivated, card_code_hash cleared, loan history preserved!
    const [deactStu] = await db
      .select({
        isActive: students.isActive,
        cardCodeHash: students.cardCodeHash,
        cardCodeIssuedAt: students.cardCodeIssuedAt,
      })
      .from(students)
      .where(eq(students.id, stu1001.id));
    expect(deactStu?.isActive).toBe(false);
    expect(deactStu?.cardCodeHash).toBeNull();
    expect(deactStu?.cardCodeIssuedAt).toBeNull();

    const loanHistory = await db
      .select({ id: loans.id })
      .from(loans)
      .where(eq(loans.studentId, stu1001.id));
    expect(loanHistory).toHaveLength(1);

    // Verify School B with WebP logo gracefully generates A4 PDF without crashing
    const createBRes = await app.inject({
      method: "POST",
      url: "/api/v1/students",
      headers: { authorization: `Bearer ${librarianTokenB}` },
      payload: {
        schoolNumber: "5001",
        fullName: "Okul B WebP Test",
        grade: "12",
        section: "A",
      },
    });
    expect(createBRes.statusCode).toBe(201);

    const webpPdfRes = await app.inject({
      method: "POST",
      url: "/api/v1/students/cards/issue-pdf",
      headers: { authorization: `Bearer ${librarianTokenB}` },
      payload: { mode: "unissued" },
    });
    expect(webpPdfRes.statusCode).toBe(200);
    expect(webpPdfRes.rawPayload.subarray(0, 5).toString("ascii")).toBe(
      "%PDF-",
    );

    // Verify audit_logs contain zero student names or school numbers
    const recentAudits = await db
      .select({
        action: auditLogs.action,
        metadataJson: auditLogs.metadataJson,
      })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.schoolId, schoolAId),
          inArray(auditLogs.action, [
            "STUDENT_CARD_CODES_ISSUED_PDF",
            "STUDENT_BULK_DEACTIVATE",
          ]),
        ),
      )
      .orderBy(desc(auditLogs.createdAt));

    expect(recentAudits.length).toBeGreaterThanOrEqual(3);
    const auditDump = JSON.stringify(recentAudits);
    expect(auditDump).not.toContain("Zeynep");
    expect(auditDump).not.toContain("1001");
    expect(auditDump).not.toContain("STD1001");
  });
});
