import fontkit from "@pdf-lib/fontkit";
import {
  COPY_LOAN_STATUS_LABELS_TR,
  INVENTORY_SESSION_STATUS_LABELS_TR,
} from "@farabi/shared";
import { eq } from "drizzle-orm";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { schools, type FarabiDatabase } from "../../db/index";
import { AppError } from "../../errors";
import { writeAuditLog } from "../inventory-helpers";
import {
  A4_HEIGHT_PT,
  A4_WIDTH_PT,
  MM_TO_PT,
  formatIsoDate,
  loadBundledFonts,
  truncateText,
} from "../labels/pdf-helpers";
import {
  getInventorySession,
  listInventoryMissingCopies,
  listInventoryScans,
  type InventoryActor,
} from "./service";

const ISTANBUL_DT = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatIstanbulDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return ISTANBUL_DT.format(d);
}

interface PdfCursor {
  doc: PDFDocument;
  page: PDFPage;
  y: number;
  fontRegular: PDFFont;
  fontBold: PDFFont;
  marginX: number;
  marginTop: number;
  marginBottom: number;
  contentW: number;
}

const DARK = rgb(0.09, 0.1, 0.12);
const MUTED = rgb(0.32, 0.36, 0.41);
const BORDER = rgb(0.75, 0.78, 0.82);
const HEADER_BG = rgb(0.94, 0.95, 0.96);

function ensureSpace(cursor: PdfCursor, neededPt: number): void {
  if (cursor.y - neededPt < cursor.marginBottom) {
    cursor.page = cursor.doc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
    cursor.y = A4_HEIGHT_PT - cursor.marginTop;
  }
}

function drawSectionTable(
  cursor: PdfCursor,
  title: string,
  headers: string[],
  colWidths: number[],
  rows: string[][],
  emptyText: string,
): void {
  ensureSpace(cursor, 48);
  cursor.y -= 10;
  cursor.page.drawText(title, {
    x: cursor.marginX,
    y: cursor.y,
    size: 10.5,
    font: cursor.fontBold,
    color: DARK,
  });
  cursor.y -= 12;

  if (rows.length === 0) {
    cursor.page.drawText(emptyText, {
      x: cursor.marginX,
      y: cursor.y,
      size: 8.5,
      font: cursor.fontRegular,
      color: MUTED,
    });
    cursor.y -= 14;
    return;
  }

  const rowH = 16;
  const drawHeader = () => {
    cursor.page.drawRectangle({
      x: cursor.marginX,
      y: cursor.y - rowH + 4,
      width: cursor.contentW,
      height: rowH,
      color: HEADER_BG,
      borderColor: BORDER,
      borderWidth: 0.5,
    });
    let x = cursor.marginX + 4;
    for (let i = 0; i < headers.length; i += 1) {
      cursor.page.drawText(headers[i]!, {
        x,
        y: cursor.y - 7,
        size: 7.5,
        font: cursor.fontBold,
        color: DARK,
        maxWidth: colWidths[i]! - 6,
      });
      x += colWidths[i]!;
    }
    cursor.y -= rowH;
  };

  drawHeader();

  for (const row of rows) {
    if (cursor.y - rowH < cursor.marginBottom) {
      cursor.page = cursor.doc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
      cursor.y = A4_HEIGHT_PT - cursor.marginTop;
      drawHeader();
    }
    cursor.page.drawRectangle({
      x: cursor.marginX,
      y: cursor.y - rowH + 4,
      width: cursor.contentW,
      height: rowH,
      borderColor: BORDER,
      borderWidth: 0.35,
    });
    let x = cursor.marginX + 4;
    for (let i = 0; i < row.length; i += 1) {
      cursor.page.drawText(row[i]!, {
        x,
        y: cursor.y - 7,
        size: 7.5,
        font: cursor.fontRegular,
        color: DARK,
        maxWidth: colWidths[i]! - 6,
      });
      x += colWidths[i]!;
    }
    cursor.y -= rowH;
  }

  cursor.y -= 6;
}

export async function generateInventorySessionPdf(
  db: FarabiDatabase,
  actor: InventoryActor,
  sessionId: string,
): Promise<{ buffer: Buffer; filename: string }> {
  const { schoolId, userId } = actor;
  const session = await getInventorySession(db, schoolId, sessionId);

  const [school] = await db
    .select({ name: schools.name, code: schools.code })
    .from(schools)
    .where(eq(schools.id, schoolId))
    .limit(1);

  if (!school) {
    throw new AppError(404, "SCHOOL_NOT_FOUND", "Okul kaydı bulunamadı.");
  }

  const [missingRes, misplacedRes, unexpectedRes, unregisteredRes] =
    await Promise.all([
      listInventoryMissingCopies(db, schoolId, sessionId, {
        page: 1,
        limit: 100,
      }),
      listInventoryScans(db, schoolId, sessionId, {
        page: 1,
        limit: 100,
        result: "misplaced",
      }),
      listInventoryScans(db, schoolId, sessionId, {
        page: 1,
        limit: 100,
        result: "unexpected_status",
      }),
      listInventoryScans(db, schoolId, sessionId, {
        page: 1,
        limit: 100,
        result: "unregistered",
      }),
    ]);

  const { regular, bold } = await loadBundledFonts();
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(`${school.name} - Envanter Sayım Raporu`);
  doc.setCreator("FARABİ");

  const fontRegular = await doc.embedFont(regular, { subset: true });
  const fontBold = await doc.embedFont(bold, { subset: true });

  const marginX = 14 * MM_TO_PT;
  const marginTop = 16 * MM_TO_PT;
  const marginBottom = 18 * MM_TO_PT;
  const contentW = A4_WIDTH_PT - marginX * 2;

  const cursor: PdfCursor = {
    doc,
    page: doc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]),
    y: A4_HEIGHT_PT - marginTop,
    fontRegular,
    fontBold,
    marginX,
    marginTop,
    marginBottom,
    contentW,
  };

  // Header
  cursor.page.drawText(truncateText(school.name, 70), {
    x: marginX,
    y: cursor.y,
    size: 13,
    font: fontBold,
    color: DARK,
  });
  cursor.y -= 16;

  cursor.page.drawText("Kütüphane Envanter Sayım Tutanağı ve Özeti", {
    x: marginX,
    y: cursor.y,
    size: 11,
    font: fontBold,
    color: DARK,
  });
  cursor.y -= 14;

  const metaLines = [
    `Oturum: ${session.title ?? "Envanter Sayımı"}  |  Durum: ${INVENTORY_SESSION_STATUS_LABELS_TR[session.status]}`,
    `Kapsam: ${session.scopeLabel}`,
    `Başlatan: ${session.startedByName}  |  Başlangıç: ${formatIstanbulDateTime(session.startedAt)}`,
    `Kapanış: ${formatIstanbulDateTime(session.completedAt)}${session.completedByName ? ` (${session.completedByName})` : ""}  |  Rapor Tarihi: ${formatIstanbulDateTime(new Date().toISOString())}`,
  ];
  for (const line of metaLines) {
    cursor.page.drawText(truncateText(line, 110), {
      x: marginX,
      y: cursor.y,
      size: 8.5,
      font: fontRegular,
      color: MUTED,
    });
    cursor.y -= 12;
  }

  // Summary table
  const s = session.summary;
  drawSectionTable(
    cursor,
    "Özet Sayım Sonuçları",
    ["Ölçüt", "Adet"],
    [contentW * 0.72, contentW * 0.28],
    [
      ["Beklenen Müsait Nüsha", String(s.expectedCount)],
      ["Rafta Doğrulanan Nüsha", String(s.foundCount)],
      ["Eksik (Okutulmayan) Nüsha", String(s.missingCount)],
      ["Ödünçte Olan Nüsha", String(s.onLoanCount)],
      ["Yanlış Rafta Bulunan Nüsha", String(s.misplacedCount)],
      ["Beklenmeyen Durumdaki Nüsha", String(s.unexpectedStatusCount)],
      ["Kayıtsız Barkod Okutması", String(s.unregisteredCount)],
      ["Mükerrer Okutma", String(s.duplicateCount)],
      ["Toplam Okutma İşlemi", String(s.totalScanEvents)],
    ],
    "Özet bilgi bulunamadı.",
  );

  // Discrepancy tables (capped at first 100 rows per table for legacy safety)
  drawSectionTable(
    cursor,
    `Eksik (Okutulmayan) Nüshalar${missingRes.meta.total > 100 ? ` (İlk 100 / ${missingRes.meta.total})` : ""}`,
    ["Demirbaş No", "Eser Adı", "Birim", "Raf"],
    [contentW * 0.22, contentW * 0.44, contentW * 0.2, contentW * 0.14],
    missingRes.items.map((item) => [
      truncateText(item.assetNumber, 24),
      truncateText(item.materialTitle, 44),
      truncateText(item.unitName, 20),
      truncateText(item.shelfCode ?? "—", 12),
    ]),
    "Eksik nüsha bulunmadı.",
  );

  drawSectionTable(
    cursor,
    `Yanlış Rafta Bulunanlar${misplacedRes.meta.total > 100 ? ` (İlk 100 / ${misplacedRes.meta.total})` : ""}`,
    ["Demirbaş No", "Eser Adı", "Kayıtlı Birim", "Kayıtlı Raf"],
    [contentW * 0.22, contentW * 0.44, contentW * 0.2, contentW * 0.14],
    misplacedRes.items.map((item) => [
      truncateText(item.scannedCode, 24),
      truncateText(item.materialTitle ?? "—", 44),
      truncateText(item.copyUnitNameAtScan ?? item.currentUnitName ?? "—", 20),
      truncateText(item.copyShelfCodeAtScan ?? item.currentShelfCode ?? "—", 12),
    ]),
    "Yanlış rafta bulunan nüsha yok.",
  );

  drawSectionTable(
    cursor,
    `Beklenmeyen Durumdakiler${unexpectedRes.meta.total > 100 ? ` (İlk 100 / ${unexpectedRes.meta.total})` : ""}`,
    ["Demirbaş No", "Eser Adı", "Durum", "Okutma Zamanı"],
    [contentW * 0.22, contentW * 0.42, contentW * 0.16, contentW * 0.2],
    unexpectedRes.items.map((item) => [
      truncateText(item.scannedCode, 24),
      truncateText(item.materialTitle ?? "—", 42),
      item.copyLoanStatusAtScan
        ? COPY_LOAN_STATUS_LABELS_TR[item.copyLoanStatusAtScan]
        : "—",
      formatIstanbulDateTime(item.scannedAt),
    ]),
    "Beklenmeyen durumda nüsha yok.",
  );

  drawSectionTable(
    cursor,
    `Kayıtsız Barkodlar${unregisteredRes.meta.total > 100 ? ` (İlk 100 / ${unregisteredRes.meta.total})` : ""}`,
    ["Okutulan Kod", "Okutan", "Okutma Zamanı"],
    [contentW * 0.36, contentW * 0.36, contentW * 0.28],
    unregisteredRes.items.map((item) => [
      truncateText(item.scannedCode, 32),
      truncateText(item.scannedByName, 32),
      formatIstanbulDateTime(item.scannedAt),
    ]),
    "Kayıtsız barkod okutması yok.",
  );

  // Sign-off block
  ensureSpace(cursor, 76);
  cursor.y -= 18;
  cursor.page.drawLine({
    start: { x: marginX, y: cursor.y },
    end: { x: marginX + contentW, y: cursor.y },
    thickness: 0.6,
    color: BORDER,
  });
  cursor.y -= 18;

  const colLeftX = marginX + 10;
  const colRightX = marginX + contentW * 0.56;
  cursor.page.drawText("Kütüphane Sorumlusu", {
    x: colLeftX,
    y: cursor.y,
    size: 9.5,
    font: fontBold,
    color: DARK,
  });
  cursor.page.drawText("Okul Müdürü", {
    x: colRightX,
    y: cursor.y,
    size: 9.5,
    font: fontBold,
    color: DARK,
  });
  cursor.y -= 26;
  cursor.page.drawText("Ad Soyad / İmza: ______________________", {
    x: colLeftX,
    y: cursor.y,
    size: 8.5,
    font: fontRegular,
    color: MUTED,
  });
  cursor.page.drawText("Ad Soyad / İmza: ______________________", {
    x: colRightX,
    y: cursor.y,
    size: 8.5,
    font: fontRegular,
    color: MUTED,
  });

  const bytes = await doc.save();

  await writeAuditLog(db, {
    schoolId,
    actorUserId: userId,
    action: "INVENTORY_REPORT_PDF_GENERATED",
    entityType: "inventory_session",
    entityId: sessionId,
  });

  return {
    buffer: Buffer.from(bytes),
    filename: `envanter-sayim-${formatIsoDate(new Date())}.pdf`,
  };
}
