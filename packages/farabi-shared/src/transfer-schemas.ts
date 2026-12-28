import { z } from "zod";
import { isValidAssetCode, parseBarcode } from "./barcode";

const MIN_PUBLICATION_YEAR = 1450;
const MAX_PUBLICATION_YEAR = new Date().getFullYear() + 1;

export const MEB_TRANSFER_HEADERS = [
  "Demirbaş No",
  "ISBN",
  "Eser Adı",
  "Yazar",
  "Yayınevi",
  "Yayın Yılı",
] as const;

export type MebTransferHeader = (typeof MEB_TRANSFER_HEADERS)[number];

const MEB_COLUMN_KEYS = [
  "assetNumber",
  "isbn",
  "title",
  "author",
  "publisher",
  "publicationYear",
  "copyCount",
] as const;

export type MebColumnKey = (typeof MEB_COLUMN_KEYS)[number];

export const MEB_COLUMN_LABELS_TR: Record<MebColumnKey, string> = {
  assetNumber: "Demirbaş No",
  isbn: "ISBN",
  title: "Eser Adı",
  author: "Yazar",
  publisher: "Yayınevi",
  publicationYear: "Yayın Yılı",
  copyCount: "Kitap Sayısı",
};

/** For the rows of a file, and for the copies that one import adds. */
export const MEB_IMPORT_MAX_ROWS = 2000;
/** Above this, it is more likely the total at the end of a list than a book. */
export const MEB_IMPORT_MAX_COPIES_PER_ROW = 100;
export const MEB_IMPORT_MAX_FILE_BYTES = 5 * 1024 * 1024;
export const LABEL_PDF_MAX_COPIES = 200;

export const MEB_IMPORT_MODES = [
  /** Every row adds a copy, to a title the school has or to a new one. */
  "add_copies",
  /** Fills in missing details of the school's titles. Adds neither copies nor titles. */
  "update_metadata_only",
] as const;
export type MebImportMode = (typeof MEB_IMPORT_MODES)[number];

const mebImportModeSchema = z
  .enum(MEB_IMPORT_MODES, { error: "Geçersiz içe aktarım türü." })
  .default("add_copies");

export const mebImportPreviewQuerySchema = z.object({ mode: mebImportModeSchema });

export const LABEL_PDF_LAYOUTS = ["a4_3x8", "a4_2x7"] as const;
export type LabelPdfLayout = (typeof LABEL_PDF_LAYOUTS)[number];

export const LABEL_PDF_LAYOUT_LABELS_TR: Record<LabelPdfLayout, string> = {
  a4_3x8: "A4 3×8 — 24 Etiket (70×37 mm)",
  a4_2x7: "A4 2×7 — 14 Etiket (Geniş)",
} as const;

/**
 * Normalizes a spreadsheet header using Turkish-aware case folding,
 * diacritic removal, and whitespace collapsing.
 */
export function normalizeMebHeader(raw: string): string {
  return raw
    .replace(/\uFEFF/g, "")
    .replace(/İ/g, "i")
    .replace(/I/g, "i")
    .replace(/ı/g, "i")
    .toLocaleLowerCase("tr-TR")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const MEB_HEADER_ALIAS_MAP: Readonly<Record<string, MebColumnKey>> = {
  "demirbas no": "assetNumber",
  "demirbas numarasi": "assetNumber",
  demirbas: "assetNumber",
  "demirbas kodu": "assetNumber",
  isbn: "isbn",
  "isbn 13": "isbn",
  "isbn 10": "isbn",
  isbn13: "isbn",
  isbn10: "isbn",
  "isbn no": "isbn",
  "eser adi": "title",
  eser: "title",
  "eserin adi": "title",
  "kitap adi": "title",
  "kitabin adi": "title",
  "kitap ismi": "title",
  "kitabin ismi": "title",
  baslik: "title",
  yazar: "author",
  yazari: "author",
  "yazar adi": "author",
  "yazar adi soyadi": "author",
  "yazarin adi": "author",
  "yazarin adi soyadi": "author",
  "kitabin yazari": "author",
  yazarlar: "author",
  yayinevi: "publisher",
  "yayin evi": "publisher",
  yayinci: "publisher",
  basimevi: "publisher",
  "basim evi": "publisher",
  "yayin yili": "publicationYear",
  "yayin tarihi": "publicationYear",
  "basim yili": "publicationYear",
  "basim tarihi": "publicationYear",
  "baski yili": "publicationYear",
  "baski tarihi": "publicationYear",
  yil: "publicationYear",
  // Never "basım sayısı" or "baskı sayısı": those are the edition.
  "kitap sayisi": "copyCount",
  "kitabin sayisi": "copyCount",
  "kitap adedi": "copyCount",
  "nusha sayisi": "copyCount",
  adet: "copyCount",
  adedi: "copyCount",
  miktar: "copyCount",
};

/**
 * Resolves a raw Excel header cell to its canonical MEB column key, or null if unrecognized.
 */
export function resolveMebColumnKey(raw: string): MebColumnKey | null {
  const normalized = normalizeMebHeader(raw);
  return MEB_HEADER_ALIAS_MAP[normalized] ?? null;
}

/**
 * The year in a cell such as "2005" or "15.03.2005". Undefined when there is none, or more than one
 * that it could be.
 */
export function parsePublicationYear(text: string): number | undefined {
  const years = new Set(
    (text.match(/(?<!\d)\d{4}(?!\d)/g) ?? [])
      .map(Number)
      .filter((year) => year >= MIN_PUBLICATION_YEAR && year <= MAX_PUBLICATION_YEAR),
  );
  const [year] = years;
  return years.size === 1 ? year : undefined;
}

/** The number in a cell such as "3" or "3 adet", or null when it is no sensible number of copies. */
export function parseCopyCount(text: string): number | null {
  const digits = /^(\d{1,4}) ?(?:adet|tane)?$/i.exec(text.trim())?.[1];
  const count = Number(digits);
  return digits && count >= 1 && count <= MEB_IMPORT_MAX_COPIES_PER_ROW ? count : null;
}

function preprocessOptionalTrimmed(value: unknown): unknown {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length === 0 ? undefined : trimmed;
  }
  return value;
}

function preprocessOptionalYear(value: unknown): unknown {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  if (typeof value === "number") {
    return value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") {
      return undefined;
    }
    return Number(trimmed);
  }
  return Number.NaN;
}

const COPY_COUNT_MESSAGE = `Kitap sayısı 1 ile ${MEB_IMPORT_MAX_COPIES_PER_ROW} arasında bir tam sayı olmalıdır.`;

export const mebNormalizedRowSchema = z.object({
  assetNumber: z.preprocess(
    preprocessOptionalTrimmed,
    z
      .string({ error: "Demirbaş numarası metin olmalıdır." })
      .transform((val, ctx) => {
        const trimmed = val.trim();
        if (/\s/.test(trimmed) || !isValidAssetCode(trimmed)) {
          ctx.addIssue({
            code: "custom",
            message:
              "Demirbaş numarası geçerli bir barkod olmalıdır (1-32 karakter, harf/rakam/tek tire).",
          });
          return z.NEVER;
        }
        return trimmed.toUpperCase();
      })
      .optional(),
  ),
  isbn: z.preprocess(
    preprocessOptionalTrimmed,
    z
      .string({ error: "ISBN alanı metin olmalıdır." })
      .transform((val, ctx) => {
        const parsed = parseBarcode(val);
        if (parsed.kind !== "ISBN_13") {
          ctx.addIssue({
            code: "custom",
            message: "Geçersiz ISBN-13 veya ISBN-10 kontrol basamağı.",
          });
          return z.NEVER;
        }
        return parsed.normalized;
      })
      .optional(),
  ),
  title: z
    .string({ error: "Eser adı zorunludur." })
    .trim()
    .min(1, "Eser adı boş olamaz.")
    .max(300, "Eser adı en fazla 300 karakter olabilir."),
  author: z.preprocess(
    preprocessOptionalTrimmed,
    z
      .string({ error: "Yazar alanı metin olmalıdır." })
      .max(200, "Yazar alanı en fazla 200 karakter olabilir.")
      .optional(),
  ),
  publisher: z.preprocess(
    preprocessOptionalTrimmed,
    z
      .string({ error: "Yayınevi alanı metin olmalıdır." })
      .max(200, "Yayınevi alanı en fazla 200 karakter olabilir.")
      .optional(),
  ),
  publicationYear: z.preprocess(
    preprocessOptionalYear,
    z
      .number({ error: "Yayın yılı geçerli bir tam sayı olmalıdır." })
      .int("Yayın yılı tam sayı olmalıdır.")
      .min(
        MIN_PUBLICATION_YEAR,
        `Yayın yılı ${MIN_PUBLICATION_YEAR} veya sonrasında olmalıdır.`,
      )
      .max(
        MAX_PUBLICATION_YEAR,
        `Yayın yılı en fazla ${MAX_PUBLICATION_YEAR} olabilir.`,
      )
      .optional(),
  ),
  copyCount: z
    .number({ error: COPY_COUNT_MESSAGE })
    .int(COPY_COUNT_MESSAGE)
    .min(1, COPY_COUNT_MESSAGE)
    .max(MEB_IMPORT_MAX_COPIES_PER_ROW, COPY_COUNT_MESSAGE)
    .default(1),
}).refine((row) => !row.assetNumber || row.copyCount === 1, {
  path: ["copyCount"],
  message:
    "Demirbaş numarası yazılı satırda kitap sayısı 1 olmalıdır; aynı numara birden çok nüshaya verilemez.",
});

export type MebNormalizedRow = z.infer<typeof mebNormalizedRowSchema>;
export type MebNormalizedRowInput = z.input<typeof mebNormalizedRowSchema>;

export const mebImportPreviewRowStatusSchema = z.enum([
  "valid",
  "warning",
  "error",
]);
export type MebImportPreviewRowStatus = z.infer<
  typeof mebImportPreviewRowStatusSchema
>;

export const mebImportPreviewRowSchema = z.object({
  rowNumber: z.number().int().min(1),
  status: mebImportPreviewRowStatusSchema,
  assetNumber: z.string().nullable(),
  isbn: z.string().nullable(),
  title: z.string(),
  author: z.string(),
  publisher: z.string().nullable(),
  publicationYear: z.number().int().nullable(),
  /** How many copies the row adds. */
  copyCount: z.number().int().min(1).default(1),
  messages: z.array(z.string()),
  /** The row is imported, but something in it is missing or was not understood. */
  isIncomplete: z.boolean().optional(),
  isDuplicateAsset: z.boolean().optional(),
  /** The school already has this title. */
  matchesExistingTitle: z.boolean().optional(),
});

export type MebImportPreviewRow = z.infer<typeof mebImportPreviewRowSchema>;

export const mebImportPreviewResponseSchema = z.object({
  totalRows: z.number().int().min(0),
  validRows: z.number().int().min(0),
  warningRows: z.number().int().min(0),
  errorRows: z.number().int().min(0),
  truncated: z.boolean().default(false),
  /** The headings of the file, and what each was taken for. */
  columns: z
    .array(z.object({ header: z.string(), key: z.enum(MEB_COLUMN_KEYS).nullable() }))
    .default([]),
  incompleteRows: z.number().int().min(0).default(0),
  copiesToAdd: z.number().int().min(0).default(0),
  /** Rows without an asset number that would add one more copy to a title the school has. */
  existingTitleBlankAssetRows: z.number().int().min(0).default(0),
  rows: z.array(mebImportPreviewRowSchema).max(MEB_IMPORT_MAX_ROWS),
});

export type MebImportPreviewResponse = z.infer<
  typeof mebImportPreviewResponseSchema
>;

export const tooManyCopiesMessage = (copies: number) =>
  `Listede toplam ${copies} nüsha var; tek seferde en fazla ${MEB_IMPORT_MAX_ROWS} nüsha eklenebilir. Listeyi bölüp ayrı ayrı yükleyin.`;

const countCopies = (rows: ReadonlyArray<{ copyCount: number }>) =>
  rows.reduce((sum, row) => sum + row.copyCount, 0);

export const mebImportCommitRequestSchema = z.object({
  unitId: z
    .string({ error: "Hedef birim seçimi zorunludur." })
    .uuid("Geçersiz hedef birim kimliği."),
  rows: z
    .array(mebNormalizedRowSchema)
    .min(1, "İçe aktarılacak en az bir geçerli satır olmalıdır.")
    .max(
      MEB_IMPORT_MAX_ROWS,
      `Tek seferde en fazla ${MEB_IMPORT_MAX_ROWS} satır içe aktarılabilir.`,
    )
    .refine((rows) => countCopies(rows) <= MEB_IMPORT_MAX_ROWS, {
      error: (issue) => tooManyCopiesMessage(countCopies(issue.input as MebNormalizedRow[])),
    }),
  skipDuplicates: z.boolean().default(true),
  mode: mebImportModeSchema,
});

export type MebImportCommitRequest = z.input<
  typeof mebImportCommitRequestSchema
>;
export type MebImportCommitParsed = z.infer<
  typeof mebImportCommitRequestSchema
>;

export const mebImportCommitResponseSchema = z.object({
  createdMaterials: z.number().int().min(0),
  reusedMaterials: z.number().int().min(0),
  createdCopies: z.number().int().min(0),
  /** With `update_metadata_only`: rows for which the school has no title. */
  skippedRows: z.number().int().min(0),
  /** Titles that got a missing ISBN, publisher or year. Left out of `add_copies` if there are none. */
  updatedMaterials: z.number().int().min(0).optional(),
});

export type MebImportCommitResponse = z.infer<
  typeof mebImportCommitResponseSchema
>;

export const labelPdfRequestSchema = z.object({
  copyIds: z
    .array(z.string().uuid("Geçersiz nüsha kimliği."))
    .min(1, "En az bir nüsha seçilmelidir.")
    .max(
      LABEL_PDF_MAX_COPIES,
      `Tek PDF dosyasında en fazla ${LABEL_PDF_MAX_COPIES} etiket üretilebilir.`,
    )
    .optional(),
  schoolMaterialId: z.string().uuid("Geçersiz materyal kimliği.").optional(),
  unitId: z.string().uuid("Geçersiz birim kimliği.").optional(),
  layout: z.enum(LABEL_PDF_LAYOUTS).default("a4_3x8"),
  includeSpineLabel: z.boolean().default(true),
});

export type LabelPdfRequest = z.input<typeof labelPdfRequestSchema>;
export type LabelPdfParsed = z.infer<typeof labelPdfRequestSchema>;
