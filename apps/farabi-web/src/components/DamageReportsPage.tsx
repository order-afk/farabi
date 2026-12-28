import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import {
  DAMAGE_REPORT_STATUSES,
  DAMAGE_REPORT_STATUS_LABELS_TR,
  DAMAGE_SEVERITIES,
  DAMAGE_SEVERITY_LABELS_TR,
  DAMAGE_TYPES,
  DAMAGE_TYPE_LABELS_TR,
  type DamageReportDto,
  type DamageReportMutationResponse,
  type DamageReportStatus,
  type DamageReportSummary,
  type DamageSeverity,
  type DamageType,
  type PaginatedMeta,
  type ReservationDto,
} from "@farabi/shared";
import { formatApiError } from "../lib/api-client";
import {
  downloadDamageReportsPdf,
  listDamageReports,
} from "../lib/damage-reports-client";
import { formatDateTimeTr, formatDateTr } from "../lib/date-format";
import { triggerBrowserDownload } from "../lib/transfer-client";
import {
  CreateDamageReportDialog,
  DamageReportDetailDialog,
  ResolveDamageReportDialog,
} from "./DamageReportDialogs";
import { PaginationControls } from "./PaginationControls";

const DEFAULT_LIMIT = 25;

const EMPTY_SUMMARY: DamageReportSummary = {
  totalCount: 0,
  openCount: 0,
  underRepairCount: 0,
  repairedCount: 0,
  withdrawnCount: 0,
};

const STATUS_TABS: ReadonlyArray<{
  id: DamageReportStatus | "";
  label: string;
}> = [
  { id: "", label: "Tümü" },
  ...DAMAGE_REPORT_STATUSES.map((status) => ({
    id: status,
    label: DAMAGE_REPORT_STATUS_LABELS_TR[status],
  })),
];

function getStatusBadgeStyle(status: DamageReportStatus): CSSProperties {
  switch (status) {
    case "open":
      return {
        backgroundColor: "var(--farabi-danger-soft)",
        color: "var(--farabi-danger-text)",
      };
    case "under_repair":
      return {
        backgroundColor: "var(--farabi-gold-soft)",
        color: "var(--farabi-gold-text)",
      };
    case "repaired":
      return {
        backgroundColor: "var(--farabi-teal-soft)",
        color: "var(--farabi-teal-text)",
      };
    case "withdrawn":
      return {
        backgroundColor: "var(--farabi-surface-subtle)",
        color: "var(--farabi-text)",
        border: "1px solid var(--farabi-border-strong)",
      };
  }
}

function getSeverityBadgeStyle(severity: DamageSeverity): CSSProperties {
  switch (severity) {
    case "severe":
      return {
        backgroundColor: "var(--farabi-danger-soft)",
        color: "var(--farabi-danger-text)",
      };
    case "moderate":
      return {
        backgroundColor: "var(--farabi-gold-soft)",
        color: "var(--farabi-gold-text)",
      };
    case "minor":
      return {
        backgroundColor: "var(--farabi-surface-subtle)",
        color: "var(--farabi-text)",
      };
  }
}

function formatTodayTr(): string {
  return new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date());
}

function formatIsoFilterDateTr(isoDate: string): string {
  const [y, m, d] = isoDate.split("-");
  return y && m && d ? `${d}.${m}.${y}` : isoDate;
}

interface DamageReportsPageProps {
  schoolName: string;
  initialSearch?: string;
  /** When embedded inside ReportsPage, acts as a printable year-end report tab with a link to full management. */
  reportMode?: boolean;
  onOpenFullManagement?: () => void;
}

export default function DamageReportsPage({
  schoolName,
  initialSearch = "",
  reportMode = false,
  onOpenFullManagement,
}: DamageReportsPageProps) {
  const [statusFilter, setStatusFilter] = useState<DamageReportStatus | "">("");
  const [severityFilter, setSeverityFilter] = useState<DamageSeverity | "">("");
  const [damageTypeFilter, setDamageTypeFilter] = useState<DamageType | "">("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [appliedSearch, setAppliedSearch] = useState(initialSearch);
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<DamageReportDto[]>([]);
  const [meta, setMeta] = useState<PaginatedMeta>({
    page: 1,
    limit: DEFAULT_LIMIT,
    total: 0,
    totalPages: 0,
  });
  const [summary, setSummary] = useState<DamageReportSummary>(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "warning";
    message: string;
  } | null>(null);
  const [promotedReservation, setPromotedReservation] =
    useState<ReservationDto | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [inspectReport, setInspectReport] = useState<DamageReportDto | null>(
    null,
  );
  const [resolveReport, setResolveReport] = useState<DamageReportDto | null>(
    null,
  );

  const createBtnRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const latestLoadRef = useRef(0);

  useEffect(() => {
    setSearchInput(initialSearch);
    setAppliedSearch(initialSearch);
    setPage(1);
  }, [initialSearch]);

  const dateRangeInvalid = Boolean(fromDate && toDate && fromDate > toDate);

  const loadReports = useCallback(async () => {
    if (dateRangeInvalid) {
      setErrorMessage("Bitiş tarihi başlangıç tarihinden önce olamaz.");
      setLoading(false);
      return;
    }
    const loadId = ++latestLoadRef.current;
    const isLatest = () => loadId === latestLoadRef.current;
    setLoading(true);
    setErrorMessage(null);
    try {
      const response = await listDamageReports({
        page,
        limit: DEFAULT_LIMIT,
        status: statusFilter || undefined,
        severity: severityFilter || undefined,
        damageType: damageTypeFilter || undefined,
        q: appliedSearch || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      });
      if (!isLatest()) return;
      setItems(response.items);
      setMeta(response.meta);
      setSummary(response.summary);
      if (page > 1 && page > response.meta.totalPages) {
        setPage(Math.max(1, response.meta.totalPages));
      }
    } catch (err) {
      if (!isLatest()) return;
      setErrorMessage(formatApiError(err, "Hasar kayıtları yüklenemedi."));
    } finally {
      if (isLatest()) setLoading(false);
    }
  }, [
    appliedSearch,
    damageTypeFilter,
    dateRangeInvalid,
    fromDate,
    page,
    severityFilter,
    statusFilter,
    toDate,
  ]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  const handleResetFilters = () => {
    setStatusFilter("");
    setSeverityFilter("");
    setDamageTypeFilter("");
    setFromDate("");
    setToDate("");
    setSearchInput("");
    setAppliedSearch("");
    setPage(1);
  };

  const handleCreated = (result: DamageReportMutationResponse) => {
    setCreateOpen(false);
    setPromotedReservation(null);
    setFeedback({
      tone: "success",
      message: `${result.report.materialTitle} (${result.report.assetNumber}) için hasar kaydı açıldı (${DAMAGE_REPORT_STATUS_LABELS_TR[result.report.status]}).`,
    });
    void loadReports();
  };

  const handleUpdated = (result: DamageReportMutationResponse) => {
    setResolveReport(null);
    setInspectReport(null);
    setPromotedReservation(result.promotedReservation);
    if (result.report.status === "repaired") {
      setFeedback({
        tone: result.promotedReservation ? "warning" : "success",
        message: result.promotedReservation
          ? `${result.report.assetNumber} onarıldı ve sıradaki rezervasyon için ayrıldı — kitabı ayırma rafına koyun.`
          : `${result.report.assetNumber} onarıldı ve rafa iade edilmeye hazır duruma getirildi.`,
      });
    } else if (result.report.status === "withdrawn") {
      setFeedback({
        tone: "warning",
        message: `${result.report.assetNumber} ayıklandı ve kullanım dışı bırakıldı.`,
      });
    } else {
      setFeedback({
        tone: "success",
        message: `${result.report.assetNumber} kaydı "${DAMAGE_REPORT_STATUS_LABELS_TR[result.report.status]}" olarak güncellendi.`,
      });
    }
    void loadReports();
  };

  const handleDownloadPdf = async () => {
    if (dateRangeInvalid) {
      setErrorMessage("Bitiş tarihi başlangıç tarihinden önce olamaz.");
      return;
    }
    setPdfBusy(true);
    setErrorMessage(null);
    try {
      const file = await downloadDamageReportsPdf({
        status: statusFilter || undefined,
        severity: severityFilter || undefined,
        damageType: damageTypeFilter || undefined,
        q: appliedSearch || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      });
      triggerBrowserDownload(file);
      setFeedback({
        tone: "success",
        message: `Hasar özeti PDF indirildi: ${file.filename}`,
      });
    } catch (err) {
      setErrorMessage(
        formatApiError(err, "Hasar özeti PDF dosyası indirilemedi."),
      );
    } finally {
      setPdfBusy(false);
    }
  };

  const hasActiveFilters = Boolean(
    statusFilter ||
      severityFilter ||
      damageTypeFilter ||
      fromDate ||
      toDate ||
      appliedSearch,
  );

  const filterSummaryParts: string[] = [];
  if (statusFilter) {
    filterSummaryParts.push(
      `Durum: ${DAMAGE_REPORT_STATUS_LABELS_TR[statusFilter]}`,
    );
  }
  if (severityFilter) {
    filterSummaryParts.push(
      `Derece: ${DAMAGE_SEVERITY_LABELS_TR[severityFilter]}`,
    );
  }
  if (damageTypeFilter) {
    filterSummaryParts.push(
      `Tür: ${DAMAGE_TYPE_LABELS_TR[damageTypeFilter]}`,
    );
  }
  if (fromDate || toDate) {
    filterSummaryParts.push(
      `Tarih: ${fromDate ? formatIsoFilterDateTr(fromDate) : "Başlangıç"} – ${toDate ? formatIsoFilterDateTr(toDate) : "Bugün"}`,
    );
  }
  if (appliedSearch) {
    filterSummaryParts.push(`Arama: "${appliedSearch}"`);
  }

  const kpiCards = [
    {
      id: "damage-kpi-open",
      label: "Açık Hasarlı",
      value: summary.openCount,
      accent: "var(--farabi-danger)",
      valueColor:
        summary.openCount > 0 ? "var(--farabi-danger-text)" : "var(--farabi-text)",
    },
    {
      id: "damage-kpi-under-repair",
      label: "Onarımda",
      value: summary.underRepairCount,
      accent: "var(--farabi-gold)",
      valueColor:
        summary.underRepairCount > 0
          ? "var(--farabi-gold-text)"
          : "var(--farabi-text)",
    },
    {
      id: "damage-kpi-repaired",
      label: "Onarıldı",
      value: summary.repairedCount,
      accent: "var(--farabi-teal)",
      valueColor: "var(--farabi-teal-text)",
    },
    {
      id: "damage-kpi-withdrawn",
      label: "Ayıklandı",
      value: summary.withdrawnCount,
      accent: "var(--farabi-primary)",
      valueColor: "var(--farabi-text)",
    },
  ];

  return (
    <section
      aria-label="Hasar ve Onarım Kayıtları"
      data-testid={reportMode ? "damage-report-tab-panel" : "damage-reports-page"}
      className="space-y-4"
    >
      {/* Print-only institutional header for @media print year-end records */}
      <div
        className="print-only border-b pb-3 mb-3 space-y-1"
        data-testid="damage-print-header"
        style={{ borderColor: "var(--farabi-border-strong)" }}
      >
        <p className="text-base font-bold font-editorial">{schoolName}</p>
        <p className="text-sm font-bold">
          Kütüphane Hasar, Onarım ve Ayıklama Kayıtları Özeti
        </p>
        <p className="text-xs tabular-nums">
          Yazdırma Tarihi: {formatTodayTr()} · Filtre:{" "}
          {filterSummaryParts.length > 0 ? filterSummaryParts.join(" · ") : "Tümü"}
        </p>
        <p className="text-xs font-semibold tabular-nums">
          Toplam: {summary.totalCount} · Açık: {summary.openCount} · Onarımda:{" "}
          {summary.underRepairCount} · Onarıldı: {summary.repairedCount} ·
          Ayıklandı: {summary.withdrawnCount}
        </p>
      </div>

      {/* Screen header */}
      <div
        className="no-print flex flex-wrap items-start justify-between gap-3 pb-2.5 border-b"
        style={{ borderColor: "var(--farabi-border)" }}
      >
        <div>
          {reportMode ? (
            <h2 className="text-base font-bold font-editorial">
              Hasar, Onarım ve Ayıklama Özeti
            </h2>
          ) : (
            <h1 className="text-xl font-bold font-editorial tracking-tight">
              Hasar &amp; Onarım
            </h1>
          )}
          <p
            className="text-xs mt-0.5"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            Hasarlı kitapları kaydedin, onarım veya ayıklama kararlarını takip
            edin ve dönem sonu dökümü alın.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!reportMode && (
            <button
              ref={createBtnRef}
              type="button"
              onClick={() => {
                setFeedback(null);
                setPromotedReservation(null);
                setCreateOpen(true);
              }}
              data-testid="damage-new-report-btn"
              className="farabi-btn-primary rounded px-3.5 py-1.5 text-sm font-bold cursor-pointer"
            >
              + Yeni Hasar Kaydı
            </button>
          )}
          {reportMode && onOpenFullManagement && (
            <button
              type="button"
              onClick={onOpenFullManagement}
              data-testid="damage-open-management-btn"
              className="farabi-btn-secondary rounded px-3 py-1.5 text-sm font-semibold cursor-pointer"
            >
              Hasar Kayıtlarını Yönet
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            data-testid="damage-print-btn"
            className="farabi-btn-secondary rounded px-3 py-1.5 text-sm font-semibold cursor-pointer"
          >
            Yazdır
          </button>
          <button
            type="button"
            disabled={pdfBusy}
            onClick={() => void handleDownloadPdf()}
            data-testid="damage-pdf-btn"
            className="farabi-btn-secondary rounded px-3 py-1.5 text-sm font-semibold cursor-pointer"
          >
            {pdfBusy ? "PDF Hazırlanıyor..." : "PDF İndir"}
          </button>
        </div>
      </div>

      {/* KPI summary cards */}
      <div
        className="grid grid-cols-2 lg:grid-cols-4 gap-3"
        data-testid="damage-kpi-grid"
      >
        {kpiCards.map((card) => (
          <div
            key={card.id}
            data-testid={card.id}
            className="farabi-sheet border-t-[3px] p-3.5"
            style={{ borderTopColor: card.accent }}
          >
            <p
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: "var(--farabi-text-muted)" }}
            >
              {card.label}
            </p>
            <p
              className="text-2xl font-bold mt-1 tabular-nums"
              style={{ color: card.valueColor }}
            >
              {card.value}
            </p>
          </div>
        ))}
      </div>

      {feedback && (
        <div
          role="status"
          data-testid="damage-feedback"
          className="no-print rounded border px-3.5 py-2.5 text-sm font-medium"
          style={
            feedback.tone === "warning"
              ? {
                  backgroundColor: "var(--warning-bg)",
                  borderColor: "var(--warning-border)",
                  color: "var(--warning-fg)",
                }
              : {
                  backgroundColor: "var(--success-bg)",
                  borderColor: "var(--success-border)",
                  color: "var(--success-fg)",
                }
          }
        >
          {feedback.message}
        </div>
      )}

      {promotedReservation && (
        <div
          role="status"
          data-testid="damage-promoted-reservation"
          className="no-print rounded border-2 p-3.5 space-y-1"
          style={{
            backgroundColor: "var(--farabi-gold-soft)",
            borderColor: "var(--farabi-gold)",
            color: "var(--farabi-gold-text)",
          }}
        >
          <p className="text-sm font-bold uppercase tracking-wide">
            Rezerve Edildi — Ayırma Rafına Koyun
          </p>
          <p className="text-sm">
            <strong>{promotedReservation.materialTitle}</strong> (
            <span className="font-mono tabular-nums">
              {promotedReservation.assignedCopyAssetNumber ?? "—"}
            </span>
            ) onarım sonrası sıradaki öğrenci{" "}
            <strong>{promotedReservation.studentFullName}</strong> (
            <span className="tabular-nums">
              {promotedReservation.studentSchoolNumber}
            </span>
            ) için ayrıldı.
          </p>
          <p className="text-xs font-semibold tabular-nums">
            Son Teslim Alma Tarihi:{" "}
            {formatDateTimeTr(promotedReservation.expiresAt)}
          </p>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          data-testid="damage-error"
          className="no-print rounded border px-3.5 py-2.5 text-sm font-medium"
          style={{
            backgroundColor: "var(--farabi-danger-soft)",
            borderColor: "var(--farabi-danger)",
            color: "var(--farabi-danger-text)",
          }}
        >
          {errorMessage}
        </div>
      )}

      {/* Filters bar */}
      <div className="no-print farabi-sheet p-3.5 space-y-3">
        <div
          className="flex flex-wrap gap-1.5"
          role="group"
          aria-label="Duruma göre filtrele"
        >
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id || "all"}
                type="button"
                aria-pressed={active}
                data-testid={`damage-filter-status-${tab.id || "all"}`}
                onClick={() => {
                  setStatusFilter(tab.id);
                  setPage(1);
                }}
                className="rounded px-3 py-1 text-xs font-semibold cursor-pointer border"
                style={
                  active
                    ? {
                        backgroundColor: "var(--farabi-primary)",
                        color: "var(--farabi-on-primary)",
                        borderColor: "var(--farabi-primary)",
                      }
                    : {
                        backgroundColor: "var(--farabi-surface)",
                        color: "var(--farabi-text)",
                        borderColor: "var(--farabi-border-control)",
                      }
                }
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <form
          onSubmit={handleSearchSubmit}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end"
        >
          <div>
            <label
              htmlFor="damage-filter-severity"
              className="block text-xs font-semibold mb-1"
            >
              Derece
            </label>
            <select
              id="damage-filter-severity"
              data-testid="damage-filter-severity"
              value={severityFilter}
              onChange={(e) => {
                setSeverityFilter(e.target.value as DamageSeverity | "");
                setPage(1);
              }}
              className="farabi-input w-full rounded px-2.5 py-1.5 text-sm"
            >
              <option value="">Tüm Dereceler</option>
              {DAMAGE_SEVERITIES.map((sev) => (
                <option key={sev} value={sev}>
                  {DAMAGE_SEVERITY_LABELS_TR[sev]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="damage-filter-type"
              className="block text-xs font-semibold mb-1"
            >
              Hasar Türü
            </label>
            <select
              id="damage-filter-type"
              data-testid="damage-filter-type"
              value={damageTypeFilter}
              onChange={(e) => {
                setDamageTypeFilter(e.target.value as DamageType | "");
                setPage(1);
              }}
              className="farabi-input w-full rounded px-2.5 py-1.5 text-sm"
            >
              <option value="">Tüm Türler</option>
              {DAMAGE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {DAMAGE_TYPE_LABELS_TR[type]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="damage-filter-from"
              className="block text-xs font-semibold mb-1"
            >
              Başlangıç Tarihi
            </label>
            <input
              id="damage-filter-from"
              data-testid="damage-filter-from"
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              className="farabi-input w-full rounded px-2.5 py-1.5 text-sm tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="damage-filter-to"
              className="block text-xs font-semibold mb-1"
            >
              Bitiş Tarihi
            </label>
            <input
              id="damage-filter-to"
              data-testid="damage-filter-to"
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="farabi-input w-full rounded px-2.5 py-1.5 text-sm tabular-nums"
            />
          </div>

          <div className="sm:col-span-2 flex flex-wrap sm:flex-nowrap items-end gap-2">
            <div className="flex-1 min-w-0">
              <label
                htmlFor="damage-search-input"
                className="block text-xs font-semibold mb-1"
              >
                Arama
              </label>
              <input
                ref={searchInputRef}
                id="damage-search-input"
                data-testid="damage-search-input"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Demirbaş, eser veya açıklama..."
                className="farabi-input w-full rounded px-3 py-1.5 text-sm"
              />
            </div>
            <button
              type="submit"
              data-testid="damage-search-submit"
              className="farabi-btn-primary rounded px-3 py-1.5 text-sm font-semibold cursor-pointer shrink-0"
            >
              Ara
            </button>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                data-testid="damage-filter-reset"
                className="farabi-btn-secondary rounded px-2.5 py-1.5 text-xs font-semibold cursor-pointer shrink-0"
              >
                Temizle
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Accessible scrollable table region */}
      <div
        tabIndex={0}
        role="region"
        aria-label="Hasar ve onarım kayıtları listesi"
        className="farabi-sheet overflow-x-auto"
      >
        <table
          data-testid="damage-reports-table"
          className="w-full text-left text-sm border-collapse"
        >
          <thead>
            <tr
              className="border-b text-xs uppercase tracking-wide"
              style={{
                backgroundColor: "var(--farabi-surface-subtle)",
                borderColor: "var(--farabi-border)",
                color: "var(--farabi-text-muted)",
              }}
            >
              <th scope="col" className="px-3 py-2.5 font-bold">
                Demirbaş
              </th>
              <th scope="col" className="px-3 py-2.5 font-bold">
                Eser
              </th>
              <th scope="col" className="px-3 py-2.5 font-bold">
                Durum
              </th>
              <th scope="col" className="px-3 py-2.5 font-bold">
                Derece / Tür
              </th>
              <th scope="col" className="px-3 py-2.5 font-bold">
                Tarih / Görevli
              </th>
              <th scope="col" className="px-3 py-2.5 font-bold">
                Açıklama / Sonuç
              </th>
              <th
                scope="col"
                className="no-print px-3 py-2.5 font-bold text-right"
              >
                İşlem
              </th>
            </tr>
          </thead>
          <tbody>
            {loading && items.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-3 py-6 text-center text-sm"
                  style={{ color: "var(--farabi-text-muted)" }}
                >
                  Hasar kayıtları yükleniyor...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-3 py-6 text-center text-sm"
                  style={{ color: "var(--farabi-text-muted)" }}
                >
                  {hasActiveFilters
                    ? "Seçili filtrelere uyan hasar kaydı bulunamadı."
                    : "Henüz kayıtlı hasar bildirimi bulunmuyor."}
                </td>
              </tr>
            ) : (
              items.map((item) => {
                const isActive =
                  item.status === "open" || item.status === "under_repair";
                return (
                  <tr
                    key={item.id}
                    data-testid={`damage-row-${item.assetNumber}`}
                    className="border-b last:border-b-0 align-top"
                    style={{ borderColor: "var(--farabi-border)" }}
                  >
                    <th
                      scope="row"
                      className="px-3 py-2.5 font-mono font-semibold text-xs tabular-nums whitespace-nowrap"
                    >
                      <div>{item.assetNumber}</div>
                      <div
                        className="font-sans font-normal text-[11px] mt-0.5"
                        style={{ color: "var(--farabi-text-muted)" }}
                      >
                        {item.unitName}
                        {item.shelfCode ? ` · ${item.shelfCode}` : ""}
                      </div>
                    </th>
                    <td className="px-3 py-2.5 min-w-[160px]">
                      <div className="font-semibold">{item.materialTitle}</div>
                      {item.materialAuthor && (
                        <div
                          className="text-xs"
                          style={{ color: "var(--farabi-text-muted)" }}
                        >
                          {item.materialAuthor}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        data-testid="damage-status-badge"
                        className="inline-block rounded px-2 py-0.5 text-xs font-bold"
                        style={getStatusBadgeStyle(item.status)}
                      >
                        {DAMAGE_REPORT_STATUS_LABELS_TR[item.status]}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className="inline-block rounded px-2 py-0.5 text-xs font-semibold"
                        style={getSeverityBadgeStyle(item.severity)}
                      >
                        {DAMAGE_SEVERITY_LABELS_TR[item.severity]}
                      </span>
                      <div
                        className="text-xs mt-1"
                        style={{ color: "var(--farabi-text-muted)" }}
                      >
                        {DAMAGE_TYPE_LABELS_TR[item.damageType]}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-xs whitespace-nowrap tabular-nums">
                      <div>{formatDateTr(item.createdAt)}</div>
                      <div style={{ color: "var(--farabi-text-muted)" }}>
                        {item.reportedByName}
                      </div>
                      {item.resolvedAt && (
                        <div
                          className="mt-1 font-semibold"
                          style={{ color: "var(--farabi-teal-text)" }}
                        >
                          Karar: {formatDateTr(item.resolvedAt)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs max-w-[280px]">
                      <p className="break-words">{item.description}</p>
                      {item.resolutionNotes && (
                        <p
                          className="mt-1 pt-1 border-t break-words"
                          style={{
                            borderColor: "var(--farabi-border)",
                            color: "var(--farabi-text-muted)",
                          }}
                        >
                          <strong style={{ color: "var(--farabi-text)" }}>
                            Sonuç:
                          </strong>{" "}
                          {item.resolutionNotes}
                        </p>
                      )}
                    </td>
                    <td className="no-print px-3 py-2.5 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => setInspectReport(item)}
                        data-testid="damage-inspect-btn"
                        className="farabi-btn-secondary rounded px-2.5 py-1 text-xs font-semibold cursor-pointer"
                      >
                        İncele
                      </button>
                      {!reportMode && isActive && (
                        <button
                          type="button"
                          onClick={() => setResolveReport(item)}
                          data-testid="damage-resolve-btn"
                          className="farabi-btn-primary rounded px-2.5 py-1 text-xs font-bold cursor-pointer"
                        >
                          İşlem Yap
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <PaginationControls
        page={meta.page}
        totalPages={meta.totalPages}
        disabled={loading}
        summary={
          meta.total > 0 ? `Toplam ${meta.total} kayıt` : undefined
        }
        ariaLabel="Hasar kayıtları sayfalama"
        testId="damage-pagination"
        onPageChange={setPage}
      />

      {createOpen && (
        <CreateDamageReportDialog
          returnFocusRef={createBtnRef}
          onCancel={() => setCreateOpen(false)}
          onCreated={handleCreated}
        />
      )}

      {inspectReport && (
        <DamageReportDetailDialog
          report={inspectReport}
          onClose={() => setInspectReport(null)}
          onRequestResolve={
            !reportMode &&
            (inspectReport.status === "open" ||
              inspectReport.status === "under_repair")
              ? () => {
                  const target = inspectReport;
                  setInspectReport(null);
                  setResolveReport(target);
                }
              : undefined
          }
        />
      )}

      {resolveReport && (
        <ResolveDamageReportDialog
          report={resolveReport}
          returnFocusRef={searchInputRef}
          onCancel={() => setResolveReport(null)}
          onUpdated={handleUpdated}
        />
      )}
    </section>
  );
}
