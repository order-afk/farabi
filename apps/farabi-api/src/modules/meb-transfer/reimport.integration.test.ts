import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import writeXlsxFile, { type Row } from "write-excel-file/node";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  MEB_TRANSFER_HEADERS,
  type MebImportCommitRequest,
  type MebImportCommitResponse,
  type MebImportPreviewResponse,
} from "@farabi/shared";
import { buildApp } from "../../app";
import { loadConfig } from "../../config";
import {
  auditLogs,
  catalogRecords,
  copies,
  createDbClient,
  libraryUnits,
  memberships,
  schoolMaterials,
  schools,
  users,
  type FarabiDatabase,
} from "../../db/index";
import { deleteTestSchools } from "../../db/school-cleanup.test-util";
import { signAccessToken } from "../auth/crypto";

const ACCESS_SECRET = "test-jwt-access-secret-minimum-32-characters!!";
const ISBN_A = "9789750719387";
const ISBN_B = "9780306406157";
const TITLE = "Işığın Çocukları";
const AUTHOR = "Sentetik Yazarhan";

type ImportRow = MebImportCommitRequest["rows"][number];

interface School {
  id: string;
  unitId: string;
  headers: { authorization: string };
}

describe("Importing the same MEB Excel again (PostgreSQL 16)", () => {
  let db: FarabiDatabase;
  let pool: pg.Pool;
  let app: FastifyInstance;
  let school: School;
  const schoolIds: string[] = [];

  async function createSchool(): Promise<School> {
    const suffix = randomUUID().slice(0, 8);
    const [created] = await db
      .insert(schools)
      .values({ code: `TKR-${suffix}`, name: "Sentetik Okul", city: "Düzce", district: "Merkez" })
      .returning({ id: schools.id });
    const schoolId = created!.id;
    schoolIds.push(schoolId);
    const [unit] = await db
      .insert(libraryUnits)
      .values({ schoolId, name: "Ana Kütüphane", unitType: "main" })
      .returning({ id: libraryUnits.id });
    const [user] = await db
      .insert(users)
      .values({
        username: `tkr.${suffix}`,
        passwordHash: "sentetik-kullanilmayan-ozet",
        fullName: "Sentetik Kullanıcı",
      })
      .returning({ id: users.id });
    await db.insert(memberships).values({ schoolId, userId: user!.id, role: "librarian" });
    const token = await signAccessToken(
      { userId: user!.id, schoolId, role: "librarian" },
      ACCESS_SECRET,
    );
    return { id: schoolId, unitId: unit!.id, headers: { authorization: `Bearer ${token}` } };
  }

  async function commit(
    rows: ImportRow[],
    options: Partial<MebImportCommitRequest> = {},
  ): Promise<MebImportCommitResponse> {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/meb/import/commit",
      headers: school.headers,
      payload: { unitId: school.unitId, rows, ...options },
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json();
  }

  async function preview(rows: ImportRow[], query = "") {
    const cell = (value: unknown) => ({ value: value === undefined ? "" : String(value), type: String });
    const sheet: Row[] = [
      MEB_TRANSFER_HEADERS.map(cell),
      ...rows.map((r) =>
        [r.assetNumber, r.isbn, r.title, r.author, r.publisher, r.publicationYear].map(cell),
      ),
    ];
    const boundary = "----FarabiTestBoundary";
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="meb.xlsx"\r\n` +
          "Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n",
      ),
      await writeXlsxFile(sheet, { sheet: "MEB" }).toBuffer(),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    return app.inject({
      method: "POST",
      url: `/api/v1/meb/import/preview${query}`,
      headers: {
        ...school.headers,
        "content-type": `multipart/form-data; boundary=${boundary}`,
      },
      payload,
    });
  }

  /** The school's titles, oldest first. */
  const titlesOf = (schoolId: string) =>
    db
      .select({
        isbn: catalogRecords.isbn,
        title: catalogRecords.title,
        publisher: catalogRecords.publisher,
        publicationYear: catalogRecords.publicationYear,
      })
      .from(schoolMaterials)
      .innerJoin(catalogRecords, eq(catalogRecords.id, schoolMaterials.catalogRecordId))
      .where(eq(schoolMaterials.schoolId, schoolId))
      .orderBy(asc(schoolMaterials.createdAt), asc(catalogRecords.isbn));
  const copyCount = () => db.$count(copies, eq(copies.schoolId, school.id));

  beforeAll(async () => {
    ({ db, pool } = createDbClient());
    app = await buildApp({
      config: loadConfig({
        NODE_ENV: "test",
        DATABASE_URL: process.env.DATABASE_URL,
        JWT_ACCESS_SECRET: ACCESS_SECRET,
        JWT_REFRESH_SECRET: "test-jwt-refresh-secret-minimum-32-characters!!",
        CORS_ORIGINS: "http://localhost:5173",
        API_PORT: "3000",
      }),
      db,
      logger: false,
    });
    await app.ready();
  });

  beforeEach(async () => {
    school = await createSchool();
  });

  afterAll(async () => {
    try {
      await app.close();
      await deleteTestSchools(db, schoolIds);
    } finally {
      await pool.end();
    }
  });

  describe("adding copies (the default)", () => {
    it("gives a title without an ISBN its ISBN and missing details instead of adding it twice", async () => {
      await commit([{ title: TITLE, author: AUTHOR }]);

      const result = await commit([
        {
          title: `  ${TITLE.toLocaleUpperCase("tr-TR").replace(" ", "  ")} `,
          author: AUTHOR.toLocaleUpperCase("tr-TR"),
          isbn: ISBN_A,
          publisher: "Can",
          publicationYear: 2020,
        },
      ]);

      expect(result).toEqual({
        createdMaterials: 0,
        reusedMaterials: 1,
        createdCopies: 1,
        skippedRows: 0,
        updatedMaterials: 1,
      });
      expect(await titlesOf(school.id)).toEqual([
        { isbn: ISBN_A, title: TITLE, publisher: "Can", publicationYear: 2020 },
      ]);
      expect(await copyCount()).toBe(2);
    });

    it("keeps details the title already has, and still recognises it the time after", async () => {
      await commit([{ title: TITLE, author: AUTHOR, publisher: "Can" }]);
      const withIsbn = {
        title: TITLE,
        author: AUTHOR,
        isbn: ISBN_A,
        publisher: "Can Yayınları",
        publicationYear: 2020,
      };
      await commit([withIsbn]);
      const expected = [
        { isbn: ISBN_A, title: TITLE, publisher: "Can", publicationYear: 2020 },
      ];
      expect(await titlesOf(school.id)).toEqual(expected);

      expect(await commit([withIsbn])).toMatchObject({ createdMaterials: 0 });
      // The first file again, which has no ISBNs.
      expect(
        await commit([{ title: TITLE, author: AUTHOR, publisher: "Can" }]),
      ).toMatchObject({ createdMaterials: 0 });
      expect(await titlesOf(school.id)).toEqual(expected);
    });

    it("keeps editions with different ISBNs apart", async () => {
      await commit([{ title: TITLE, author: AUTHOR }]);
      const rows = [ISBN_A, ISBN_B].map((isbn) => ({ title: TITLE, author: AUTHOR, isbn }));
      expect(await commit(rows)).toMatchObject({ createdMaterials: 1, reusedMaterials: 1 });
      expect((await titlesOf(school.id)).map(({ isbn }) => isbn).sort()).toEqual(
        [ISBN_A, ISBN_B].sort(),
      );
      expect(await commit(rows)).toMatchObject({ createdMaterials: 0, reusedMaterials: 2 });
    });

    it("prefers the title of the same publisher when several have no ISBN", async () => {
      await commit([
        { title: TITLE, author: AUTHOR, publisher: "Can" },
        { title: TITLE, author: AUTHOR, publisher: "Yapı Kredi" },
      ]);
      await commit([{ title: TITLE, author: AUTHOR, publisher: "Yapı Kredi", isbn: ISBN_A }]);
      const titles = await titlesOf(school.id);
      expect(titles).toHaveLength(2);
      expect(titles.find(({ isbn }) => isbn === ISBN_A)?.publisher).toBe("Yapı Kredi");
    });

    it("does not touch another school's title, not even through a shared catalog record", async () => {
      const other = await createSchool();
      await commit([{ title: TITLE, author: AUTHOR }]);
      const [own] = await db
        .select({ catalogRecordId: schoolMaterials.catalogRecordId })
        .from(schoolMaterials)
        .where(eq(schoolMaterials.schoolId, school.id));
      await db
        .insert(schoolMaterials)
        .values({ schoolId: other.id, catalogRecordId: own!.catalogRecordId });

      await commit([{ title: TITLE, author: AUTHOR, isbn: ISBN_A }]);

      expect((await titlesOf(school.id)).map(({ isbn }) => isbn)).toEqual([ISBN_A]);
      expect((await titlesOf(other.id)).map(({ isbn }) => isbn)).toEqual([null]);
    });

    it("warns in the preview about rows that add a copy to a title the school has", async () => {
      await commit([{ title: TITLE, author: AUTHOR, assetNumber: "TKR-1" }]);
      const res = await preview([
        { title: TITLE, author: AUTHOR, isbn: ISBN_A },
        { title: TITLE, author: AUTHOR, assetNumber: "TKR-2" },
        { title: "Okulda Olmayan", author: AUTHOR },
      ]);
      expect(res.statusCode).toBe(200);
      const body = res.json<MebImportPreviewResponse>();
      expect(body).toMatchObject({ validRows: 3, warningRows: 0, existingTitleBlankAssetRows: 1 });
      expect(body.rows.map((row) => row.matchesExistingTitle ?? false)).toEqual([
        true,
        true,
        false,
      ]);
      expect(body.rows[0]!.messages.join(" ")).toContain("okulunuzda zaten kayıtlı");
    });
  });

  describe("updating the titles only", () => {
    const mode = "update_metadata_only" as const;

    it("fills in missing details, adds no copy or title, and counts rows without a title", async () => {
      await commit([
        { title: TITLE, author: AUTHOR, assetNumber: "TKR-1" },
        { title: "İkinci Kitap", author: AUTHOR },
        { title: "Yayınevi Eksik", author: AUTHOR, isbn: ISBN_B },
      ]);
      const [before] = await db.select().from(schools).where(eq(schools.id, school.id));

      const result = await commit(
        [
          // As exported: the asset number is the one the copy already has.
          { title: TITLE, author: AUTHOR, assetNumber: "TKR-1", isbn: ISBN_A, publicationYear: 2020 },
          // Found by its ISBN alone.
          { title: "Yayınevi Eksik (Ciltli)", author: "Y. Sentetik", isbn: ISBN_B, publisher: "Can" },
          { title: "Okulda Olmayan", author: AUTHOR, isbn: "9789750802942" },
          { title: "İkinci Kitap", author: AUTHOR },
        ],
        { mode },
      );

      expect(result).toEqual({
        createdMaterials: 0,
        reusedMaterials: 3,
        createdCopies: 0,
        skippedRows: 1,
        updatedMaterials: 2,
      });
      expect(await copyCount()).toBe(3);
      const titles = await titlesOf(school.id);
      expect(titles).toHaveLength(3);
      expect(titles).toEqual(
        expect.arrayContaining([
          { isbn: ISBN_A, title: TITLE, publisher: null, publicationYear: 2020 },
          { isbn: null, title: "İkinci Kitap", publisher: null, publicationYear: null },
          { isbn: ISBN_B, title: "Yayınevi Eksik", publisher: "Can", publicationYear: null },
        ]),
      );
      const [after] = await db.select().from(schools).where(eq(schools.id, school.id));
      expect(after!.assetSequence).toBe(before!.assetSequence);

      const audits = await db
        .select({ metadata: auditLogs.metadataJson })
        .from(auditLogs)
        .where(and(eq(auditLogs.schoolId, school.id), inArray(auditLogs.action, ["MEB_EXCEL_IMPORT"])))
        .orderBy(asc(auditLogs.createdAt));
      expect(audits.at(-1)!.metadata).toMatchObject({ mode, createdCopies: 0, updatedMaterials: 2 });
    });

    it("never replaces an ISBN: another edition counts as not found", async () => {
      await commit([{ title: TITLE, author: AUTHOR, isbn: ISBN_A }]);
      expect(
        await commit([{ title: TITLE, author: AUTHOR, isbn: ISBN_B, publisher: "Can" }], { mode }),
      ).toMatchObject({ reusedMaterials: 0, skippedRows: 1, updatedMaterials: 0 });
      expect(await titlesOf(school.id)).toEqual([
        { isbn: ISBN_A, title: TITLE, publisher: null, publicationYear: null },
      ]);
    });

    it("previews what will be filled in and lists the rows without a title", async () => {
      await commit([{ title: TITLE, author: AUTHOR, assetNumber: "TKR-1" }]);
      const res = await preview(
        [
          { title: TITLE, author: AUTHOR, assetNumber: "TKR-1", isbn: ISBN_A, publisher: "Can" },
          { title: TITLE, author: AUTHOR, isbn: ISBN_A, publisher: "Can" },
          { title: "Okulda Olmayan", author: AUTHOR },
        ],
        `?mode=${mode}`,
      );
      const body = res.json<MebImportPreviewResponse>();
      expect(body).toMatchObject({
        validRows: 2,
        warningRows: 1,
        errorRows: 0,
        existingTitleBlankAssetRows: 0,
      });
      expect(body.rows.map(({ status }) => status)).toEqual(["valid", "valid", "warning"]);
      expect(body.rows[0]!.messages.join(" ")).toContain("ISBN, yayınevi");
      expect(body.rows[1]!.messages.join(" ")).toContain("eksik bilgi yok");
      expect(body.rows[2]!.messages.join(" ")).toContain("eşleşen eser bulunamadı");
    });

    it("refuses an unknown mode", async () => {
      const res = await preview([{ title: TITLE, author: AUTHOR }], "?mode=delete_all");
      expect(res.statusCode).toBe(400);
    });
  });
});
