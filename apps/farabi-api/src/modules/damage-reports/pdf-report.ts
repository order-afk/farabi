import fontkit from "@pdf-lib/fontkit";
import {
  DAMAGE_REPORT_STATUS_LABELS_TR,
  DAMAGE_SEVERITY_LABELS_TR,
  DAMAGE_TYPE_LABELS_TR,
  type DamageReportsPdfQuery,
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
  listDamageReportsForExport,
  type DamageReportActor,
} from "./service";

const ISTANBUL_DATE = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const ISTANBUL_DATETIME = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatDateTr(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return ISTANBUL_DATE.format(d);
}

function formatDateTimeTr(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return ISTANBUL_DATETIME.format(d);
}

function formatIsoFilterDateTr(isoDate: string): string {
  const [y, m, d] = isoDate.split("-");
  return y && m && d ? `${d}.${m}.${y}` : isoDate;
}

const DARK = rgb(0.09, 0.1, 0.12);
const MUTED = rgb(0.32, 0.36, 0.41);
const BORDER = rgb(0.75, 0.78, 0.82);
const HEADER_BG = rgb(0.94, 0.95, 0.96);

const MAX_EXPORT_ROWS = 500;

export async function generateDamageReportsPdf(
  db: FarabiDatabase,
  actor: DamageReportActor,
  query: DamageReportsPdfQuery,
): Promise<{ buffer: Buffer; filename: string }> {
  const { schoolId, userId } = actor;

  const [school] = await db
    .select({ name: schools.name, code: schools.code })
    .from(schools)
    .where(eq(schools.id, schoolId))
    .limit(1);

  if (!school) {
    throw new AppError(404, "SCHOOL_NOT_FOUND", "Okul kaydı bulunamadı.");
  }

  const { items, totalMatched, summary } = await listDamageReportsForExport(
    db,
    schoolId,
    query,
    MAX_EXPORT_ROWS,
  );

  const { regular, bold } = await loadBundledFonts();
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(`${school.name} - Hasar ve Onarım Kayıtları Özeti`);
  doc.setCreator("FARABİ");

  const fontRegular: PDFFont = await doc.embedFont(regular, { subset: true });
  const fontBold: PDFFont = await doc.embedFont(bold, { subset: true });

  const marginX = 12 * MM_TO_PT;
  const marginTop = 14 * MM_TO_PT;
  const marginBottom = 16 * MM_TO_PT;
  const contentW = A4_WIDTH_PT - marginX * 2;

  let page: PDFPage = doc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
  let y = A4_HEIGHT_PT - marginTop;

  // School & report heading
  page.drawText(truncateText(school.name, 75), {
    x: marginX,
    y,
    size: 12.5,
    font: fontBold,
    color: DARK,
  });
  y -= 15;

  page.drawText("Kütüphane Hasar, Onarım ve Ayıklama Kayıtları Özeti", {
    x: marginX,
    y,
    size: 10.5,
    font: fontBold,
    color: DARK,
  });
  y -= 13;

  const filterParts: string[] = [];
  if (query.status) {
    filterParts.push(`Durum: ${DAMAGE_REPORT_STATUS_LABELS_TR[query.status]}`);
  }
  if (query.severity) {
    filterParts.push(`Derece: ${DAMAGE_SEVERITY_LABELS_TR[query.severity]}`);
  }
  if (query.damageType) {
    filterParts.push(`Tür: ${DAMAGE_TYPE_LABELS_TR[query.damageType]}`);
  }
  if (query.fromDate || query.toDate) {
    filterParts.push(
      `Tarih: ${query.fromDate ? formatIsoFilterDateTr(query.fromDate) : "Başlangıç"} – ${query.toDate ? formatIsoFilterDateTr(query.toDate) : "Bugün"}`,
    );
  }
  if (query.q) {
    filterParts.push(`Arama: "${truncateText(query.q, 32)}"`);
  }

  const metaLines = [
    `Rapor Tarihi: ${formatDateTimeTr(new Date().toISOString())}  |  Okul Kodu: ${school.code}`,
    `Filtreler: ${filterParts.length > 0 ? filterParts.join(" · ") : "Tümü"}`,
  ];
  for (const line of metaLines) {
    page.drawText(truncateText(line, 115), {
      x: marginX,
      y,
      size: 8,
      font: fontRegular,
      color: MUTED,
    });
    y -= 11;
  }

  // Summary box
  y -= 4;
  const kpis: Array<[string, number]> = [
    ["Toplam", summary.totalCount],
    ["Açık", summary.openCount],
    ["Onarımda", summary.underRepairCount],
    ["Onarıldı", summary.repairedCount],
    ["Ayıklandı", summary.withdrawnCount],
  ];
  const cellW = contentW / kpis.length;
  const boxH = 30;
  page.drawRectangle({
    x: marginX,
    y: y - boxH + 6,
    width: contentW,
    height: boxH,
    color: HEADER_BG,
    borderColor: BORDER,
    borderWidth: 0.6,
  });
  for (let i = 0; i < kpis.length; i += 1) {
    const [label, value] = kpis[i]!;
    const cx = marginX + i * cellW + 8;
    page.drawText(label, {
      x: cx,
      y: y - 5,
      size: 7.5,
      font: fontRegular,
      color: MUTED,
    });
    page.drawText(String(value), {
      x: cx,
      y: y - 18,
      size: 11,
      font: fontBold,
      color: DARK,
    });
  }
  y -= boxH + 10;

  // Table columns (total width = contentW ≈ 527 pt)
  const headers = [
    "Demirbaş",
    "Eser",
    "Durum",
    "Derece / Tür",
    "Tarih / Karar",
    "Açıklama / Sonuç Notu",
  ];
  const colWidths = [
    contentW * 0.14,
    contentW * 0.22,
    contentW * 0.11,
    contentW * 0.16,
    contentW * 0.12,
    contentW * 0.25,
  ];
  const rowH = 18;

  const drawHeader = () => {
    page.drawRectangle({
      x: marginX,
      y: y - rowH + 5,
      width: contentW,
      height: rowH,
      color: HEADER_BG,
      borderColor: BORDER,
      borderWidth: 0.5,
    });
    let x = marginX + 4;
    for (let i = 0; i < headers.length; i += 1) {
      page.drawText(headers[i]!, {
        x,
        y: y - 7,
        size: 7.5,
        font: fontBold,
        color: DARK,
        maxWidth: colWidths[i]! - 6,
      });
      x += colWidths[i]!;
    }
    y -= rowH;
  };

  if (items.length === 0) {
    page.drawText("Seçili filtrelere uyan hasar kaydı bulunmamaktadır.", {
      x: marginX,
      y,
      size: 9,
      font: fontRegular,
      color: MUTED,
    });
    y -= 16;
  } else {
    drawHeader();

    for (const item of items) {
      if (y - rowH < marginBottom) {
        page = doc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
        y = A4_HEIGHT_PT - marginTop;
        drawHeader();
      }
      page.drawRectangle({
        x: marginX,
        y: y - rowH + 5,
        width: contentW,
        height: rowH,
        borderColor: BORDER,
        borderWidth: 0.35,
      });

      const noteText = item.resolutionNotes
        ? `${truncateText(item.description, 26)} | ${truncateText(item.resolutionNotes, 26)}`
        : truncateText(item.description, 52);

      const cells = [
        truncateText(item.assetNumber, 16),
        truncateText(item.materialTitle, 28),
        DAMAGE_REPORT_STATUS_LABELS_TR[item.status],
        truncateText(
          `${DAMAGE_SEVERITY_LABELS_TR[item.severity]} · ${DAMAGE_TYPE_LABELS_TR[item.damageType]}`,
          22,
        ),
        item.resolvedAt
          ? `${formatDateTr(item.createdAt)} / ${formatDateTr(item.resolvedAt)}`
          : formatDateTr(item.createdAt),
        truncateText(noteText, 42),
      ];

      let x = marginX + 4;
      for (let i = 0; i < cells.length; i += 1) {
        page.drawText(cells[i]!, {
          x,
          y: y - 7,
          size: 7,
          font: fontRegular,
          color: DARK,
          maxWidth: colWidths[i]! - 6,
        });
        x += colWidths[i]!;
      }
      y -= rowH;
    }

    if (totalMatched > items.length) {
      y -= 8;
      if (y < marginBottom + 14) {
        page = doc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
        y = A4_HEIGHT_PT - marginTop;
      }
      page.drawText(
        `Not: Toplam ${totalMatched} kayıttan en güncel ${items.length} kayıt listelenmiştir.`,
        {
          x: marginX,
          y,
          size: 7.5,
          font: fontRegular,
          color: MUTED,
        },
      );
      y -= 12;
    }
  }

  // Signature block for year-end school records
  if (y < marginBottom + 48) {
    page = doc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
    y = A4_HEIGHT_PT - marginTop;
  }
  y -= 18;
  page.drawText("Kütüphane Sorumlusu / İmza", {
    x: marginX,
    y,
    size: 8.5,
    font: fontBold,
    color: DARK,
  });
  page.drawText("Okul Müdürü / Onay", {
    x: marginX + contentW * 0.62,
    y,
    size: 8.5,
    font: fontBold,
    color: DARK,
  });

  // Page numbers
  const pages = doc.getPages();
  for (let i = 0; i < pages.length; i += 1) {
    pages[i]!.drawText(`Sayfa ${i + 1} / ${pages.length}`, {
      x: A4_WIDTH_PT - marginX - 58,
      y: 10 * MM_TO_PT,
      size: 7.5,
      font: fontRegular,
      color: MUTED,
    });
  }

  const pdfBytes = await doc.save();

  await writeAuditLog(db, {
    schoolId,
    actorUserId: userId,
    action: "DAMAGE_REPORT_PDF_EXPORTED",
    entityType: "damage_report",
    metadataJson: {
      exportedRows: items.length,
      totalMatched,
      ...(query.status ? { status: query.status } : {}),
      ...(query.severity ? { severity: query.severity } : {}),
      ...(query.damageType ? { damageType: query.damageType } : {}),
    },
  });

  const safeDate = formatIsoDate(new Date());
  return {
    buffer: Buffer.from(pdfBytes),
    filename: `farabi-hasar-ozeti-${safeDate}.pdf`,
  };
}
