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

describe("Importing an Excel list (PostgreSQL 16)", () => {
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

  const preview = (rows: ImportRow[], query = "") =>
    previewSheet(
      [
        [...MEB_TRANSFER_HEADERS],
        ...rows.map((r) => [
          r.assetNumber,
          r.isbn,
          r.title,
          r.author,
          r.publisher,
          r.publicationYear,
        ]),
      ],
      query,
    );

  async function previewSheet(rows: unknown[][], query = "") {
    const sheet: Row[] = rows.map((row) =>
      row.map((value) => {
        if (typeof value === "number") return { value, type: Number };
        if (value instanceof Date) return { value, type: Date, format: "dd.mm.yyyy" };
        return { value: String(value ?? ""), type: String };
      }),
    );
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

  /** What the page sends after a preview. */
  const importable = ({ rows }: MebImportPreviewResponse): ImportRow[] =>
    rows
      .filter((row) => row.status === "valid")
      .map((row) => ({
        assetNumber: row.assetNumber ?? undefined,
        isbn: row.isbn ?? undefined,
        title: row.title,
        author: row.author,
        publisher: row.publisher ?? undefined,
        publicationYear: row.publicationYear ?? undefined,
        copyCount: row.copyCount,
      }));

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

  describe("a list with the school's own headings", () => {
    const HEADINGS = ["SIRA", "KITABIN ADI", "YAZARI", "BASIM TARİHİ", "KİTABIN SAYISI"];

    it("adds every book of the list, as many copies as it says", async () => {
      const res = await previewSheet([
        ["SENTETİK LİSESİ KÜTÜPHANE LİSTESİ"],
        [],
        HEADINGS,
        [1, TITLE, AUTHOR, 2005, 3],
        [2, "Tarihli Kitap", AUTHOR, new Date(Date.UTC(1998, 4, 20)), "2 adet"],
        [3, "Yazarsız Kitap", "", "1999", 1],
        [4, "Yılı Hatalı Kitap", AUTHOR, 201, 1],
        [5, "Sayısı Boş Kitap", AUTHOR, "", ""],
      ]);
      expect(res.statusCode, res.body).toBe(200);
      const body = res.json<MebImportPreviewResponse>();
      expect(body).toMatchObject({
        totalRows: 5,
        validRows: 5,
        errorRows: 0,
        incompleteRows: 3,
        copiesToAdd: 8,
      });
      expect(body.columns).toEqual([
        { header: "SIRA", key: null },
        { header: "KITABIN ADI", key: "title" },
        { header: "YAZARI", key: "author" },
        { header: "BASIM TARİHİ", key: "publicationYear" },
        { header: "KİTABIN SAYISI", key: "copyCount" },
      ]);
      // The numbers of the rows in Excel, so that they can be found there.
      expect(body.rows.map((row) => row.rowNumber)).toEqual([4, 5, 6, 7, 8]);
      expect(body.rows.map((row) => row.publicationYear)).toEqual([2005, 1998, 1999, null, null]);
      const notes = body.rows.map((row) => row.messages.join(" "));
      // Nobody expects asset numbers in a list without that column.
      expect(notes[0]).toBe("");
      expect(notes[2]).toContain("Yazar boş");
      expect(notes[3]).toContain("201");
      expect(notes[4]).toContain("Kitap sayısı boş");
      expect(body.rows.map((row) => Boolean(row.isIncomplete))).toEqual([
        false,
        false,
        true,
        true,
        true,
      ]);

      expect(await commit(importable(body))).toEqual({
        createdMaterials: 5,
        reusedMaterials: 0,
        createdCopies: 8,
        skippedRows: 0,
      });
      const added = await db
        .select({
          title: catalogRecords.title,
          author: catalogRecords.author,
          year: catalogRecords.publicationYear,
          assetNumber: copies.assetNumber,
        })
        .from(copies)
        .innerJoin(schoolMaterials, eq(schoolMaterials.id, copies.schoolMaterialId))
        .innerJoin(catalogRecords, eq(catalogRecords.id, schoolMaterials.catalogRecordId))
        .where(eq(copies.schoolId, school.id));
      expect(new Set(added.map((copy) => copy.assetNumber)).size).toBe(8);
      expect(added.filter((copy) => copy.title === TITLE)).toHaveLength(3);
      expect(added.filter((copy) => copy.title === "Tarihli Kitap")).toHaveLength(2);
      expect(added.find((copy) => copy.title === "Yazarsız Kitap")).toMatchObject({
        author: null,
        year: 1999,
      });
      expect(added.find((copy) => copy.title === "Yılı Hatalı Kitap")).toMatchObject({
        author: AUTHOR,
        year: null,
      });
    });

    it("leaves out rows whose number of books makes no sense, and says why", async () => {
      const res = await previewSheet([
        HEADINGS,
        [1, TITLE, AUTHOR, 2005, 0],
        [2, "Metin Sayılı", AUTHOR, 2005, "çok"],
        ["", "TOPLAM", "", "", 1449],
      ]);
      const body = res.json<MebImportPreviewResponse>();
      expect(body).toMatchObject({ validRows: 0, errorRows: 3, copiesToAdd: 0 });
      for (const row of body.rows) {
        expect(row.messages.join(" ")).toContain("1 ile 100 arasında");
      }
    });

    it("refuses more copies than one import may add", async () => {
      const res = await previewSheet([
        HEADINGS,
        ...Array.from({ length: 21 }, (_, i) => [i + 1, `Set ${i}`, AUTHOR, 2005, 100]),
      ]);
      expect(res.statusCode).toBe(422);
      expect(res.json()).toMatchObject({ error: { code: "COPY_LIMIT_EXCEEDED" } });
      expect(res.body).toContain("2100");
    });

    it("names the headings it found when the title or the author is missing", async () => {
      const res = await previewSheet([
        ["Sıra", "Kitabın Adı", "Raf"],
        [1, TITLE, "A1"],
      ]);
      expect(res.statusCode).toBe(422);
      const { error } = res.json<{ error: { code: string; message: string } }>();
      expect(error.code).toBe("MISSING_REQUIRED_COLUMNS");
      expect(error.message).toContain("Yazar");
      expect(error.message).toContain("Sıra, Kitabın Adı, Raf");
    });

    it("completes authors and years when the corrected list is uploaded to update titles", async () => {
      const mode = "update_metadata_only" as const;
      const list = (author: string, year: number) => [
        HEADINGS,
        [1, "Şiirler", "Başka Yazar", 2001, 1],
        [2, "Şiirler", author, year, 2],
      ];
      const first = (await previewSheet(list("", 201))).json<MebImportPreviewResponse>();
      await commit(importable(first));
      expect(await copyCount()).toBe(3);

      const res = await previewSheet(list(AUTHOR, 2011), `?mode=${mode}`);
      const corrected = res.json<MebImportPreviewResponse>();
      expect(corrected).toMatchObject({ validRows: 2, warningRows: 0 });
      expect(corrected.rows[1]!.messages.join(" ")).toContain("yazar, yayın yılı");
      expect(await commit(importable(corrected), { mode })).toMatchObject({
        createdCopies: 0,
        updatedMaterials: 1,
      });

      const authors = await db
        .select({ author: catalogRecords.author, year: catalogRecords.publicationYear })
        .from(schoolMaterials)
        .innerJoin(catalogRecords, eq(catalogRecords.id, schoolMaterials.catalogRecordId))
        .where(eq(schoolMaterials.schoolId, school.id))
        .orderBy(asc(catalogRecords.publicationYear));
      expect(authors).toEqual([
        { author: "Başka Yazar", year: 2001 },
        { author: AUTHOR, year: 2011 },
      ]);
      expect(await copyCount()).toBe(3);

      // Once more: nothing is left to complete, and it is still found.
      const again = (
        await previewSheet(list(AUTHOR, 2011), `?mode=${mode}`)
      ).json<MebImportPreviewResponse>();
      expect(again.rows[1]!.messages.join(" ")).toContain("eksik bilgi yok");
    });

    it("does not add a copy to a title without an author on the word of its name alone", async () => {
      await commit([{ title: "Şiirler" }]);
      expect(await commit([{ title: "Şiirler", author: AUTHOR }])).toMatchObject({
        createdMaterials: 1,
        reusedMaterials: 0,
      });
      expect(await commit([{ title: "Şiirler", copyCount: 2 }])).toMatchObject({
        createdMaterials: 0,
        reusedMaterials: 1,
        createdCopies: 2,
      });
    });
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
