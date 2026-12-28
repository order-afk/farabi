import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { readSheet, type CellValue, type SheetData } from "read-excel-file/node";
import writeXlsxFile, { type Row } from "write-excel-file/node";
import {
  MEB_COLUMN_LABELS_TR,
  MEB_DEFAULT_SETTINGS,
  MEB_IMPORT_MAX_ROWS,
  MEB_TRANSFER_HEADERS,
  isValidAssetCode,
  mebNormalizedRowSchema,
  parseCopyCount,
  parsePublicationYear,
  resolveMebColumnKey,
  tooManyCopiesMessage,
  type MebColumnKey,
  type MebImportCommitParsed,
  type MebImportCommitResponse,
  type MebImportMode,
  type MebImportPreviewResponse,
  type MebImportPreviewRow,
  type MebNormalizedRow,
} from "@farabi/shared";
import {
  catalogRecords,
  copies,
  libraryUnits,
  schoolMaterials,
  schools,
  type FarabiDatabase,
} from "../../db/index";
import { transactionWithDeadlockRetry } from "../../db/transaction";
import { AppError } from "../../errors";
import { updateCatalogRecord } from "../catalog/catalog-record";
import {
  lockSchoolMaterialsInTx,
  offerAvailableCopiesToQueueInTx,
} from "../circulation/service";
import { queueMissingCovers, restartCoverSearch } from "../covers/backfill-service";
import { coverSearchFor } from "../covers/cover-status";
import { writeAuditLog } from "../inventory-helpers";
import { missingDetails, SchoolTitles, type SchoolTitle } from "./school-titles";

/**
 * Neutralizes spreadsheet formula injection by prefixing risky leading characters
 * with a single quote so Excel/LibreOffice treat the cell strictly as text.
 */
export function sanitizeExcelFormulaCell(value: string): string {
  if (value.length === 0) {
    return value;
  }
  if (/^[\t\r]|^\s*[=+\-@]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

function extractCellText(value: CellValue | null | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return "";
}

type DbTransaction = Parameters<Parameters<FarabiDatabase["transaction"]>[0]>[0];

/** The titles that an import can match, in a fixed order. */
async function loadSchoolTitles(
  db: Pick<FarabiDatabase, "select">,
  schoolId: string,
): Promise<SchoolTitles> {
  return new SchoolTitles(
    await db
      .select({
        schoolMaterialId: schoolMaterials.id,
        catalogRecordId: schoolMaterials.catalogRecordId,
        isbn: catalogRecords.isbn,
        title: catalogRecords.title,
        author: catalogRecords.author,
        publisher: catalogRecords.publisher,
        publicationYear: catalogRecords.publicationYear,
      })
      .from(schoolMaterials)
      .innerJoin(
        catalogRecords,
        eq(catalogRecords.id, schoolMaterials.catalogRecordId),
      )
      .where(
        and(
          eq(schoolMaterials.schoolId, schoolId),
          isNull(schoolMaterials.deletedAt),
        ),
      )
      .orderBy(asc(schoolMaterials.createdAt), asc(schoolMaterials.id)),
  );
}

/** Completes the school's titles from the rows of one import, and has their covers looked for. */
class TitleCompletion {
  /** The ISBNs that were filled in, by material id. */
  readonly #newIsbns = new Map<string, string>();
  readonly #matched = new Map<string, SchoolTitle>();
  readonly #updated = new Set<string>();

  constructor(
    private readonly tx: DbTransaction,
    private readonly schoolId: string,
    private readonly titles: SchoolTitles,
  ) {}

  get updatedMaterials(): number {
    return this.#updated.size;
  }

  async apply(title: SchoolTitle, row: MebNormalizedRow): Promise<void> {
    this.#matched.set(title.schoolMaterialId, title);
    const details = missingDetails(title, row);
    if (Object.keys(details).length === 0) return;
    const { catalogRecordId } = await updateCatalogRecord(
      this.tx,
      { ...title, schoolId: this.schoolId },
      details,
    );
    title.catalogRecordId = catalogRecordId;
    this.titles.fillIn(title, details);
    this.#updated.add(title.schoolMaterialId);
    if (details.isbn) this.#newIsbns.set(title.schoolMaterialId, details.isbn);
  }

  async searchCovers(): Promise<void> {
    const [anyNewIsbn] = this.#newIsbns.values();
    await restartCoverSearch(
      this.tx,
      this.schoolId,
      [...this.#newIsbns.keys()],
      anyNewIsbn,
    );
    await queueMissingCovers(this.tx, this.schoolId, this.#matched.values());
  }
}

function sanitizeAssetPrefix(rawPrefix: string): string {
  const sanitized = rawPrefix
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  return sanitized || "FRB";
}

function formatIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

interface RawMappedRow {
  rowNumber: number;
  assetNumber: string;
  isbn: string;
  title: string;
  author: string;
  publisher: string;
  publicationYear: number | null;
  /** Null when the cell holds no sensible number. */
  copyCount: number | null;
  /** What is missing or was not understood; the row is imported all the same. */
  notes: string[];
}

type MappedHeading = MebImportPreviewResponse["columns"][number] & { index: number };

const HEADING_MAX_LENGTH = 60;
/** Lists often begin with the name of the school or an empty row. */
const HEADING_ROW_LIMIT = 10;

/** Finds the row with the headings and says what they mean. */
function readHeadings(sheet: SheetData): { rowIndex: number; headings: MappedHeading[] } {
  const candidates = sheet.slice(0, HEADING_ROW_LIMIT).map((row, rowIndex) => {
    const seen = new Set<MebColumnKey>();
    const headings: MappedHeading[] = [];
    row.forEach((cell, index) => {
      const header = extractCellText(cell).replace(/\s+/g, " ").trim();
      if (!header) return;
      const key = resolveMebColumnKey(header);
      const isFirst = key !== null && !seen.has(key);
      if (isFirst) seen.add(key);
      headings.push({
        header: header.slice(0, HEADING_MAX_LENGTH),
        key: isFirst ? key : null,
        index,
      });
    });
    return { rowIndex, headings, recognised: seen };
  });

  const complete = candidates.find(
    ({ recognised }) => recognised.has("title") && recognised.has("author"),
  );
  if (complete) return complete;

  const [best] = candidates.sort(
    (a, b) => b.recognised.size - a.recognised.size || a.rowIndex - b.rowIndex,
  );
  const missing = (["title", "author"] as const)
    .filter((key) => !best?.recognised.has(key))
    .map((key) => MEB_COLUMN_LABELS_TR[key]);
  const found = best?.headings.map(({ header }) => header).join(", ");
  throw new AppError(
    422,
    "MISSING_REQUIRED_COLUMNS",
    `Eksik zorunlu sütun başlığı: ${missing.join(", ")}.${found ? ` Dosyada bulunan başlıklar: ${found}.` : ""}`,
  );
}

export async function previewMebWorkbook(
  db: FarabiDatabase,
  schoolId: string,
  buffer: Buffer,
  mode: MebImportMode = "add_copies",
): Promise<MebImportPreviewResponse> {
  let sheetRows: SheetData;
  try {
    sheetRows = await readSheet(buffer);
  } catch {
    throw new AppError(
      400,
      "INVALID_FILE_TYPE",
      "Yüklenen dosya geçerli bir .xlsx Excel dosyası olarak okunamadı.",
    );
  }

  if (sheetRows.length < 1) {
    throw new AppError(
      400,
      "EMPTY_WORKBOOK",
      "Excel dosyasında okunabilir bir çalışma sayfası bulunamadı.",
    );
  }

  const { rowIndex: headerIndex, headings } = readHeadings(sheetRows);
  const columnMap = new Map<MebColumnKey, number>();
  for (const { key, index } of headings) {
    if (key) columnMap.set(key, index);
  }

  const rawRows: RawMappedRow[] = [];

  for (let idx = headerIndex + 1; idx < sheetRows.length; idx += 1) {
    const row = sheetRows[idx] ?? [];
    const getCol = (key: MebColumnKey): CellValue | null | undefined => {
      const col = columnMap.get(key);
      return col !== undefined ? row[col] : undefined;
    };

    const assetNumber = extractCellText(getCol("assetNumber")).trim();
    const isbn = extractCellText(getCol("isbn")).trim();
    const title = extractCellText(getCol("title")).trim();
    const author = extractCellText(getCol("author")).trim();
    const publisher = extractCellText(getCol("publisher")).trim();
    const yearText = extractCellText(getCol("publicationYear")).trim();
    const countText = extractCellText(getCol("copyCount")).trim();

    const isBlankRow =
      assetNumber === "" &&
      isbn === "" &&
      title === "" &&
      author === "" &&
      publisher === "" &&
      yearText === "" &&
      countText === "";

    if (isBlankRow) {
      continue;
    }

    const notes: string[] = [];
    if (author === "" && mode === "add_copies") {
      notes.push("Yazar boş; eser yazarsız kaydedilecek.");
    }
    const publicationYear = parsePublicationYear(yearText) ?? null;
    if (yearText !== "" && publicationYear === null) {
      notes.push(
        `“${yearText.slice(0, 30)}” geçerli bir basım yılı değil; yıl alınmayacak.`,
      );
    }
    // Updating titles adds no copies, whatever the list says.
    let copyCount: number | null = 1;
    if (mode === "add_copies" && columnMap.has("copyCount")) {
      if (countText === "") notes.push("Kitap sayısı boş; 1 nüsha eklenecek.");
      else copyCount = parseCopyCount(countText);
    }

    rawRows.push({
      rowNumber: idx + 1,
      assetNumber,
      isbn,
      title,
      author,
      publisher,
      publicationYear,
      copyCount,
      notes,
    });

    if (rawRows.length > MEB_IMPORT_MAX_ROWS) {
      throw new AppError(
        422,
        "ROW_LIMIT_EXCEEDED",
        `Excel dosyası en fazla ${MEB_IMPORT_MAX_ROWS} veri satırı içerebilir.`,
      );
    }
  }

  // First pass: validate rows and collect candidate asset numbers for collision lookup.
  const candidateAssets = new Set<string>();
  const parsedResults = rawRows.map((raw) => {
    const result = mebNormalizedRowSchema.safeParse({
      assetNumber: raw.assetNumber,
      isbn: raw.isbn,
      title: raw.title,
      author: raw.author,
      publisher: raw.publisher,
      publicationYear: raw.publicationYear,
      copyCount: raw.copyCount ?? Number.NaN,
    });
    if (result.success && result.data.assetNumber) {
      candidateAssets.add(result.data.assetNumber);
    }
    return { raw, result };
  });

  const existingAssetSet = new Set<string>();
  if (candidateAssets.size > 0) {
    const existingRows = await db
      .select({ assetNumber: copies.assetNumber })
      .from(copies)
      .where(
        and(
          eq(copies.schoolId, schoolId),
          inArray(copies.assetNumber, [...candidateAssets]),
          isNull(copies.deletedAt),
        ),
      );
    for (const row of existingRows) {
      existingAssetSet.add(row.assetNumber);
    }
  }

  const titles = await loadSchoolTitles(db, schoolId);
  const seenAssetsInFile = new Set<string>();
  const previewRows: MebImportPreviewRow[] = [];
  let validRows = 0;
  let warningRows = 0;
  let errorRows = 0;
  let existingTitleBlankAssetRows = 0;
  let incompleteRows = 0;
  let copiesToAdd = 0;

  for (const { raw, result } of parsedResults) {
    if (!result.success) {
      const messages = result.error.issues.map((issue) => issue.message);
      errorRows += 1;
      previewRows.push({
        rowNumber: raw.rowNumber,
        status: "error",
        assetNumber: raw.assetNumber ? raw.assetNumber.toUpperCase() : null,
        isbn: raw.isbn || null,
        title: raw.title,
        author: raw.author,
        publisher: raw.publisher || null,
        publicationYear: raw.publicationYear,
        copyCount: raw.copyCount ?? 1,
        messages,
      });
      continue;
    }

    const normalized = result.data;
    const title = titles.find(normalized, mode);
    const { copyCount } = normalized;
    const isIncomplete = raw.notes.length > 0;
    if (isIncomplete) incompleteRows += 1;

    if (mode === "update_metadata_only") {
      const details = title && missingDetails(title, normalized);
      if (title && details) titles.fillIn(title, details);
      if (title) validRows += 1;
      else warningRows += 1;
      previewRows.push({
        rowNumber: raw.rowNumber,
        status: title ? "valid" : "warning",
        assetNumber: normalized.assetNumber ?? null,
        isbn: normalized.isbn ?? null,
        title: normalized.title,
        author: normalized.author ?? "",
        publisher: normalized.publisher ?? null,
        publicationYear: normalized.publicationYear ?? null,
        copyCount,
        messages: [...raw.notes, describeCompletion(details)],
        isIncomplete,
        matchesExistingTitle: Boolean(title),
      });
      continue;
    }

    const messages = [...raw.notes];
    let isDuplicateAsset = false;

    if (!normalized.assetNumber) {
      if (columnMap.has("assetNumber")) {
        messages.push(
          "Demirbaş numarası boş; içe aktarımda otomatik üretilecektir.",
        );
      }
      if (title) {
        existingTitleBlankAssetRows += 1;
        messages.push(
          `Bu eser okulunuzda zaten kayıtlı; ${copyCount === 1 ? "bir" : copyCount} nüsha daha eklenecektir.`,
        );
      }
    } else if (existingAssetSet.has(normalized.assetNumber)) {
      isDuplicateAsset = true;
      messages.push(
        `Bu demirbaş numarası (${normalized.assetNumber}) okulunuzda zaten kayıtlı; içe aktarımda atlanacaktır.`,
      );
    } else if (seenAssetsInFile.has(normalized.assetNumber)) {
      isDuplicateAsset = true;
      messages.push(
        `Bu demirbaş numarası (${normalized.assetNumber}) dosya içinde birden fazla satırda geçiyor; mükerrer satır atlanacaktır.`,
      );
    } else {
      seenAssetsInFile.add(normalized.assetNumber);
    }

    if (isDuplicateAsset) {
      warningRows += 1;
      previewRows.push({
        rowNumber: raw.rowNumber,
        status: "warning",
        assetNumber: normalized.assetNumber ?? null,
        isbn: normalized.isbn ?? null,
        title: normalized.title,
        author: normalized.author ?? "",
        publisher: normalized.publisher ?? null,
        publicationYear: normalized.publicationYear ?? null,
        copyCount,
        messages,
        isIncomplete,
        isDuplicateAsset: true,
      });
    } else {
      validRows += 1;
      copiesToAdd += copyCount;
      previewRows.push({
        rowNumber: raw.rowNumber,
        status: "valid",
        assetNumber: normalized.assetNumber ?? null,
        isbn: normalized.isbn ?? null,
        title: normalized.title,
        author: normalized.author ?? "",
        publisher: normalized.publisher ?? null,
        publicationYear: normalized.publicationYear ?? null,
        copyCount,
        messages,
        isIncomplete,
        matchesExistingTitle: Boolean(title),
      });
    }
  }

  if (copiesToAdd > MEB_IMPORT_MAX_ROWS) {
    throw new AppError(422, "COPY_LIMIT_EXCEEDED", tooManyCopiesMessage(copiesToAdd));
  }

  return {
    totalRows: previewRows.length,
    validRows,
    warningRows,
    errorRows,
    truncated: false,
    columns: headings.map(({ header, key }) => ({ header, key })),
    incompleteRows,
    copiesToAdd,
    existingTitleBlankAssetRows,
    rows: previewRows,
  };
}

/** What `update_metadata_only` will do with a row; without details there is no title for it. */
function describeCompletion(
  details: ReturnType<typeof missingDetails> | undefined,
): string {
  if (!details) {
    return "Okulunuzda eşleşen eser bulunamadı; bu satır atlanacaktır.";
  }
  const names = [
    details.isbn && "ISBN",
    details.author && "yazar",
    details.publisher && "yayınevi",
    details.publicationYear && "yayın yılı",
  ].filter(Boolean);
  return names.length > 0
    ? `Eserin eksik bilgileri tamamlanacak: ${names.join(", ")}.`
    : "Eserde bu dosyanın tamamlayacağı eksik bilgi yok.";
}

export async function commitMebImport(
  db: FarabiDatabase,
  auth: { schoolId: string; userId: string },
  input: MebImportCommitParsed,
): Promise<MebImportCommitResponse> {
  const { schoolId, userId } = auth;
  const addsCopies = input.mode === "add_copies";

  return transactionWithDeadlockRetry(db, async (tx) => {
    const [unit] = await tx
      .select({ id: libraryUnits.id, isActive: libraryUnits.isActive })
      .from(libraryUnits)
      .where(
        and(
          eq(libraryUnits.id, input.unitId),
          eq(libraryUnits.schoolId, schoolId),
        ),
      )
      .limit(1);

    if (!unit) {
      throw new AppError(
        404,
        "UNIT_NOT_FOUND",
        "Seçilen kütüphane birimi okulunuzda bulunamadı.",
      );
    }
    if (!unit.isActive) {
      throw new AppError(
        422,
        "UNIT_INACTIVE",
        "Pasif durumdaki bir kütüphane birimine toplu aktarım yapılamaz.",
      );
    }

    const needsAutoAsset = addsCopies && input.rows.some((r) => !r.assetNumber);
    let prefix = MEB_DEFAULT_SETTINGS.defaultAssetPrefix as string;
    let nextSeq = 0;
    let seqChanged = false;

    if (needsAutoAsset) {
      const [schoolRow] = await tx
        .select({
          id: schools.id,
          assetSequence: schools.assetSequence,
          settingsJson: schools.settingsJson,
        })
        .from(schools)
        .where(eq(schools.id, schoolId))
        // Not a full FOR UPDATE, which would deadlock with a checkout of an imported title.
        .for("no key update")
        .limit(1);

      if (!schoolRow) {
        throw new AppError(404, "SCHOOL_NOT_FOUND", "Okul kaydı bulunamadı.");
      }

      prefix = sanitizeAssetPrefix(
        schoolRow.settingsJson?.defaultAssetPrefix ??
          MEB_DEFAULT_SETTINGS.defaultAssetPrefix,
      );
      nextSeq = schoolRow.assetSequence;
    }

    // Load active asset numbers scoped to this school that appear in the payload.
    const explicitAssets = [
      ...new Set(
        input.rows
          .map((r) => r.assetNumber)
          .filter((a): a is string => Boolean(a)),
      ),
    ];

    const knownAssets = new Set<string>();
    if (explicitAssets.length > 0) {
      const existingAssets = await tx
        .select({ assetNumber: copies.assetNumber })
        .from(copies)
        .where(
          and(
            eq(copies.schoolId, schoolId),
            inArray(copies.assetNumber, explicitAssets),
            isNull(copies.deletedAt),
          ),
        );
      for (const row of existingAssets) {
        knownAssets.add(row.assetNumber);
      }
    }

    const lockedMaterials = await lockSchoolMaterialsInTx(tx, schoolId, [
      ...new Set(
        (await loadSchoolTitles(tx, schoolId))
          .candidatesOf(input.rows)
          .map((title) => title.schoolMaterialId),
      ),
    ]);
    // Again, now that no other import can change the titles that matter.
    const titles = await loadSchoolTitles(tx, schoolId);
    const completion = new TitleCompletion(tx, schoolId, titles);

    const insertedCopies: (typeof copies.$inferSelect)[] = [];
    let createdMaterials = 0;
    let reusedMaterials = 0;
    let createdCopies = 0;
    let skippedRows = 0;

    const nextAssetNumber = async (): Promise<string> => {
      for (let attempt = 0; attempt < 10_000; attempt += 1) {
        nextSeq += 1;
        const candidate = `${prefix}-${String(nextSeq).padStart(6, "0")}`;
        if (!isValidAssetCode(candidate) || knownAssets.has(candidate)) {
          continue;
        }
        const [collision] = await tx
          .select({ id: copies.id })
          .from(copies)
          .where(
            and(
              eq(copies.schoolId, schoolId),
              eq(copies.assetNumber, candidate),
              isNull(copies.deletedAt),
            ),
          )
          .limit(1);
        if (!collision) {
          seqChanged = true;
          return candidate;
        }
      }
      throw new AppError(
        409,
        "ASSET_SEQUENCE_EXHAUSTED",
        "Otomatik demirbaş numarası üretilemedi.",
      );
    };

    for (const row of input.rows) {
      if (!addsCopies) {
        const title = titles.find(row, input.mode);
        if (title) {
          await completion.apply(title, row);
          reusedMaterials += 1;
        } else {
          skippedRows += 1;
        }
        continue;
      }

      if (row.assetNumber && knownAssets.has(row.assetNumber)) {
        if (input.skipDuplicates) {
          skippedRows += 1;
          continue;
        }
        throw new AppError(
          409,
          "ASSET_NUMBER_ALREADY_EXISTS",
          `Demirbaş numarası (${row.assetNumber}) zaten mevcut.`,
        );
      }

      const existingTitle = titles.find(row, input.mode);
      let schoolMaterialId: string;

      if (existingTitle) {
        schoolMaterialId = existingTitle.schoolMaterialId;
        await completion.apply(existingTitle, row);
        reusedMaterials += 1;
      } else {
        const [catalog] = await tx
          .insert(catalogRecords)
          .values({
            isbn: row.isbn ?? null,
            title: row.title,
            author: row.author ?? null,
            publisher: row.publisher ?? null,
            publicationYear: row.publicationYear ?? null,
            materialType: "book",
            language: "tr",
          })
          .returning({ id: catalogRecords.id });

        if (!catalog) {
          throw new AppError(
            500,
            "MATERIAL_CREATE_FAILED",
            "Katalog kaydı oluşturulamadı.",
          );
        }

        const [material] = await tx
          .insert(schoolMaterials)
          .values({
            schoolId,
            catalogRecordId: catalog.id,
            isLoanable: true,
            ...coverSearchFor(row.isbn),
          })
          .returning({ id: schoolMaterials.id });

        if (!material) {
          throw new AppError(
            500,
            "MATERIAL_CREATE_FAILED",
            "Okul materyali oluşturulamadı.",
          );
        }

        schoolMaterialId = material.id;
        titles.add({ ...row, schoolMaterialId, catalogRecordId: catalog.id });
        createdMaterials += 1;
      }

      for (let copy = 0; copy < row.copyCount; copy += 1) {
        const assetNumber = row.assetNumber ?? (await nextAssetNumber());
        insertedCopies.push(
          ...(await tx
            .insert(copies)
            .values({
              schoolId,
              schoolMaterialId,
              unitId: input.unitId,
              assetNumber,
              loanStatus: "available",
              condition: "good",
            })
            .returning()),
        );
        knownAssets.add(assetNumber);
        createdCopies += 1;
      }
    }

    await completion.searchCovers();

    if (seqChanged) {
      await tx
        .update(schools)
        .set({ assetSequence: nextSeq, updatedAt: new Date() })
        .where(eq(schools.id, schoolId));
    }

    await offerAvailableCopiesToQueueInTx(tx, {
      schoolId,
      actorUserId: userId,
      lockedMaterials,
      copies: insertedCopies,
      trigger: "meb_import",
    });

    await writeAuditLog(tx, {
      schoolId,
      actorUserId: userId,
      action: "MEB_EXCEL_IMPORT",
      entityType: "school",
      entityId: schoolId,
      metadataJson: {
        unitId: input.unitId,
        totalSubmitted: input.rows.length,
        createdMaterials,
        reusedMaterials,
        createdCopies,
        skippedRows,
        updatedMaterials: completion.updatedMaterials,
        skipDuplicates: input.skipDuplicates,
        mode: input.mode,
      },
    });

    return {
      createdMaterials,
      reusedMaterials,
      createdCopies,
      skippedRows,
      ...(!addsCopies || completion.updatedMaterials > 0
        ? { updatedMaterials: completion.updatedMaterials }
        : {}),
    };
  });
}

export async function exportMebWorkbook(
  db: FarabiDatabase,
  auth: { schoolId: string; userId: string },
): Promise<{ buffer: Buffer; filename: string; rowCount: number }> {
  const { schoolId, userId } = auth;

  const rows = await db.transaction(async (tx) => {
    const data = await tx
      .select({
        assetNumber: copies.assetNumber,
        isbn: catalogRecords.isbn,
        title: catalogRecords.title,
        author: catalogRecords.author,
        publisher: catalogRecords.publisher,
        publicationYear: catalogRecords.publicationYear,
      })
      .from(copies)
      .innerJoin(
        schoolMaterials,
        and(
          eq(schoolMaterials.id, copies.schoolMaterialId),
          eq(schoolMaterials.schoolId, copies.schoolId),
        ),
      )
      .innerJoin(
        catalogRecords,
        eq(catalogRecords.id, schoolMaterials.catalogRecordId),
      )
      .where(and(eq(copies.schoolId, schoolId), isNull(copies.deletedAt)))
      .orderBy(asc(copies.assetNumber));

    await writeAuditLog(tx, {
      schoolId,
      actorUserId: userId,
      action: "MEB_EXCEL_EXPORT",
      entityType: "school",
      entityId: schoolId,
      metadataJson: { rowCount: data.length },
    });

    return data;
  });

  const headerRow: Row = MEB_TRANSFER_HEADERS.map((header) => ({
    value: header,
    type: String,
    fontWeight: "bold",
  }));

  const dataRows: Row[] = rows.map((row) => [
    {
      value: sanitizeExcelFormulaCell(row.assetNumber),
      type: String,
    },
    {
      value: row.isbn ? sanitizeExcelFormulaCell(row.isbn) : "",
      type: String,
    },
    {
      value: sanitizeExcelFormulaCell(row.title),
      type: String,
    },
    {
      value: row.author ? sanitizeExcelFormulaCell(row.author) : "",
      type: String,
    },
    {
      value: row.publisher ? sanitizeExcelFormulaCell(row.publisher) : "",
      type: String,
    },
    row.publicationYear !== null && row.publicationYear !== undefined
      ? { value: row.publicationYear, type: Number }
      : { value: "", type: String },
  ]);

  const buffer = await writeXlsxFile([headerRow, ...dataRows], {
    sheet: "MEB Envanter",
    stickyRowsCount: 1,
    columns: [
      { width: 20 },
      { width: 18 },
      { width: 40 },
      { width: 28 },
      { width: 24 },
      { width: 14 },
    ],
  }).toBuffer();

  const filename = `farabi-meb-envanter-${formatIsoDate(new Date())}.xlsx`;

  return { buffer, filename, rowCount: rows.length };
}
