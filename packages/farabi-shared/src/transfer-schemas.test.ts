import { describe, expect, it } from "vitest";
import {
  LABEL_PDF_MAX_COPIES,
  MEB_IMPORT_MAX_COPIES_PER_ROW,
  MEB_IMPORT_MAX_ROWS,
  MEB_TRANSFER_HEADERS,
  labelPdfRequestSchema,
  mebImportCommitRequestSchema,
  mebNormalizedRowSchema,
  normalizeMebHeader,
  parseCopyCount,
  parsePublicationYear,
  resolveMebColumnKey,
} from "./transfer-schemas";

describe("MEB 6-Column transfer schemas", () => {
  it("exposes exact canonical 6 MEB Turkish headers", () => {
    expect(MEB_TRANSFER_HEADERS).toEqual([
      "Demirbaş No",
      "ISBN",
      "Eser Adı",
      "Yazar",
      "Yayınevi",
      "Yayın Yılı",
    ]);
  });

  it("normalizes Turkish diacritics, casing, and spacing for headers", () => {
    expect(normalizeMebHeader("  DEMİRBAŞ   NO  ")).toBe("demirbas no");
    expect(normalizeMebHeader("Yayın_Yılı")).toBe("yayin yili");
    expect(normalizeMebHeader("\uFEFFEser   Adı")).toBe("eser adi");

    expect(resolveMebColumnKey("DEMİRBAŞ NO")).toBe("assetNumber");
    expect(resolveMebColumnKey("Demirbaş")).toBe("assetNumber");
    expect(resolveMebColumnKey("ISBN-13")).toBe("isbn");
    expect(resolveMebColumnKey("Eser Adı")).toBe("title");
    expect(resolveMebColumnKey("Başlık")).toBe("title");
    expect(resolveMebColumnKey("Yazar")).toBe("author");
    expect(resolveMebColumnKey("Yayınevi")).toBe("publisher");
    expect(resolveMebColumnKey("Yayın Yılı")).toBe("publicationYear");
    expect(resolveMebColumnKey("Basım yılı")).toBe("publicationYear");
    expect(resolveMebColumnKey("Bilinmeyen Sütun")).toBeNull();
  });

  it("knows the headings that schools use in lists of their own", () => {
    for (const [header, key] of [
      ["KITABIN ADI", "title"],
      ["YAZARI", "author"],
      ["BASIM TARİHİ", "publicationYear"],
      ["KİTABIN SAYISI", "copyCount"],
      ["Kitabın Yazarı", "author"],
      ["Baskı Yılı", "publicationYear"],
      ["Adet", "copyCount"],
    ] as const) {
      expect(resolveMebColumnKey(header), header).toBe(key);
    }
    // Not the number of books: the edition, the pages and the line number.
    for (const header of ["Basım Sayısı", "Sayfa Sayısı", "Sıra No", "Raf"]) {
      expect(resolveMebColumnKey(header), header).toBeNull();
    }
  });

  it("finds the year in a date, and none where it would have to guess", () => {
    for (const [text, year] of [
      ["2005", 2005],
      ["2005.", 2005],
      ["15.03.2005", 2005],
      ["2005-03-15", 2005],
      ["Mart 2005", 2005],
      ["", undefined],
      ["201", undefined],
      ["20117", undefined],
      ["1200", undefined],
      ["1998-2001", undefined],
      ["tarihsiz", undefined],
    ] as const) {
      expect(parsePublicationYear(text), text).toBe(year);
    }
  });

  it("reads how many copies a line stands for", () => {
    for (const [text, count] of [
      ["3", 3],
      [" 12 adet", 12],
      ["2 ADET", 2],
      ["0", null],
      ["-1", null],
      ["1.5", null],
      ["iki", null],
      [String(MEB_IMPORT_MAX_COPIES_PER_ROW), MEB_IMPORT_MAX_COPIES_PER_ROW],
      [String(MEB_IMPORT_MAX_COPIES_PER_ROW + 1), null],
    ] as const) {
      expect(parseCopyCount(text), text).toBe(count);
    }
  });

  it("takes a title without an author, and one copy unless told otherwise", () => {
    expect(mebNormalizedRowSchema.parse({ title: "Nutuk", author: "  " })).toEqual({
      title: "Nutuk",
      copyCount: 1,
    });
  });

  it("refuses several copies with one asset number", () => {
    const row = { title: "Nutuk", assetNumber: "FRB-1", copyCount: 2 };
    expect(mebNormalizedRowSchema.safeParse(row).error?.issues[0]?.message).toContain(
      "kitap sayısı 1 olmalıdır",
    );
    expect(mebNormalizedRowSchema.safeParse({ ...row, copyCount: 1 }).success).toBe(true);
  });

  it("validates and normalizes valid MEB rows including ISBN-10 to ISBN-13 and uppercase asset code", () => {
    const parsed = mebNormalizedRowSchema.parse({
      assetNumber: "  frb-2026-001  ",
      isbn: "0-306-40615-2",
      title: "  Çalışkan Öğretmen  ",
      author: "  Ömer Seyfettin  ",
      publisher: "  İnkılap Kitabevi  ",
      publicationYear: "2024",
    });

    expect(parsed).toEqual({
      assetNumber: "FRB-2026-001",
      isbn: "9780306406157",
      title: "Çalışkan Öğretmen",
      author: "Ömer Seyfettin",
      publisher: "İnkılap Kitabevi",
      publicationYear: 2024,
      copyCount: 1,
    });
  });

  it("allows blank optional fields for auto-generation", () => {
    const parsed = mebNormalizedRowSchema.parse({
      assetNumber: "   ",
      isbn: "",
      title: "Kürk Mantolu Madonna",
      author: "Sabahattin Ali",
      publisher: "  ",
      publicationYear: "",
    });

    expect(parsed.assetNumber).toBeUndefined();
    expect(parsed.isbn).toBeUndefined();
    expect(parsed.publisher).toBeUndefined();
    expect(parsed.publicationYear).toBeUndefined();
  });

  it("rejects invalid asset codes, ISBN checksums, missing required fields, and out-of-range years", () => {
    expect(() =>
      mebNormalizedRowSchema.parse({
        assetNumber: "9780306406157",
        title: "Kitap",
        author: "Yazar",
      }),
    ).toThrow();

    expect(() =>
      mebNormalizedRowSchema.parse({
        isbn: "9780306406158",
        title: "Kitap",
        author: "Yazar",
      }),
    ).toThrow();

    expect(() =>
      mebNormalizedRowSchema.parse({
        title: "   ",
        author: "Yazar",
      }),
    ).toThrow();

    expect(() =>
      mebNormalizedRowSchema.parse({
        title: "Kitap",
        author: "Yazar",
        publicationYear: 1400,
      }),
    ).toThrow();

    expect(() =>
      mebNormalizedRowSchema.parse({
        title: "Kitap",
        author: "Yazar",
        publicationYear: new Date().getFullYear() + 5,
      }),
    ).toThrow();
  });

  it("validates commit request row cap and defaults", () => {
    const unitId = "11111111-1111-4111-8111-111111111111";
    const valid = mebImportCommitRequestSchema.parse({
      unitId,
      rows: [{ title: "Nutuk", author: "Mustafa Kemal Atatürk" }],
    });
    expect(valid.skipDuplicates).toBe(true);
    // Clients that know nothing of the modes keep adding copies.
    expect(valid.mode).toBe("add_copies");
    expect(() =>
      mebImportCommitRequestSchema.parse({ ...valid, mode: "replace_everything" }),
    ).toThrow();

    // The limit is for the copies as well, which take the time.
    const sets = Array.from({ length: 21 }, (_, i) => ({ title: `Set ${i}`, copyCount: 100 }));
    expect(mebImportCommitRequestSchema.safeParse({ unitId, rows: sets }).success).toBe(false);
    expect(
      mebImportCommitRequestSchema.safeParse({ unitId, rows: sets.slice(1) }).success,
    ).toBe(true);

    const tooMany = Array.from({ length: MEB_IMPORT_MAX_ROWS + 1 }, (_, i) => ({
      title: `Kitap ${i}`,
      author: "Yazar",
    }));
    expect(() =>
      mebImportCommitRequestSchema.parse({ unitId, rows: tooMany }),
    ).toThrow();
  });

  it("validates label PDF request defaults and 200-copy cap", () => {
    const parsed = labelPdfRequestSchema.parse({});
    expect(parsed.layout).toBe("a4_3x8");
    expect(parsed.includeSpineLabel).toBe(true);

    const tooManyIds = Array.from(
      { length: LABEL_PDF_MAX_COPIES + 1 },
      (_, i) =>
        `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    );
    expect(() =>
      labelPdfRequestSchema.parse({ copyIds: tooManyIds }),
    ).toThrow();
  });
});
