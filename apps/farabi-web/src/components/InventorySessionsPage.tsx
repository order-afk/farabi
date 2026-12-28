import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  COPY_LOAN_STATUS_LABELS_TR,
  INVENTORY_SCAN_RESULT_LABELS_TR,
  INVENTORY_SESSION_STATUSES,
  INVENTORY_SESSION_STATUS_LABELS_TR,
  readInventoryScanLabel,
  type InventoryMissingCopyDto,
  type InventoryScanItemDto,
  type InventoryScanResult,
  type InventorySessionDto,
  type InventorySessionStatus,
  type LibraryUnitDto,
  type ShelfLocationDto,
} from "@farabi/shared";
import { useBarcodeScanner } from "../hooks/useBarcodeScanner";
import { formatApiError } from "../lib/api-client";
import { formatDateTimeTr } from "../lib/date-format";
import { listShelves, listUnits } from "../lib/inventory-client";
import {
  createInventorySession,
  downloadInventorySessionPdf,
  getInventorySession,
  listInventoryMissing,
  listInventoryScans,
  listInventorySessions,
  reconcileMarkLost,
  reconcileMoveToShelf,
  reconcileRestoreFound,
  recordInventoryScan,
  transitionInventorySession,
} from "../lib/inventory-sessions-client";
import { triggerBrowserDownload } from "../lib/transfer-client";
import CameraBarcodeScannerModal from "./CameraBarcodeScannerModal";
import {
  CloseInventorySessionDialog,
  CreateInventorySessionDialog,
  ReconcileConfirmDialog,
  type ReconcileActionKind,
} from "./InventoryReconcileDialog";
import { isDialogOpen } from "./ModalDialog";
import { PaginationControls } from "./PaginationControls";

type DetailTab = "scans" | "missing" | "misplaced" | "unexpected" | "unregistered";

interface InventorySessionsPageProps {
  schoolName: string;
}

interface ScanBanner {
  tone: "success" | "warning" | "error";
  title: string;
  code: string;
  message: string;
  copyId: string | null;
  canMoveToShelf: boolean;
  canRestoreFound: boolean;
}

function getToneStyles(tone: "success" | "warning" | "error") {
  if (tone === "success") {
    return {
      backgroundColor: "var(--success-bg)",
      borderColor: "var(--success-border)",
      color: "var(--success-fg)",
    };
  }
  if (tone === "warning") {
    return {
      backgroundColor: "var(--warning-bg)",
      borderColor: "var(--warning-border)",
      color: "var(--warning-fg)",
    };
  }
  return {
    backgroundColor: "var(--farabi-danger-soft)",
    borderColor: "var(--farabi-danger)",
    color: "var(--farabi-danger-text)",
  };
}

function getScanResultTone(
  result: InventoryScanResult,
): "success" | "warning" | "error" {
  switch (result) {
    case "found":
      return "success";
    case "duplicate":
    case "misplaced":
    case "unexpected_status":
      return "warning";
    case "unregistered":
      return "error";
  }
}

function getSessionStatusTone(
  status: InventorySessionStatus,
): "success" | "warning" | "error" {
  switch (status) {
    case "in_progress":
    case "completed":
      return "success";
    case "paused":
      return "warning";
    case "cancelled":
      return "error";
  }
}

export default function InventorySessionsPage({
  schoolName,
}: InventorySessionsPageProps) {
  const [units, setUnits] = useState<LibraryUnitDto[]>([]);
  const [shelves, setShelves] = useState<ShelfLocationDto[]>([]);

  // List view state
  const [sessions, setSessions] = useState<InventorySessionDto[]>([]);
  const [listPage, setListPage] = useState(1);
  const [listTotalPages, setListTotalPages] = useState(0);
  const [listTotal, setListTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState<InventorySessionStatus | "">("");
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  // Active session detail state
  const [activeSession, setActiveSession] = useState<InventorySessionDto | null>(
    null,
  );
  const [activeTab, setActiveTab] = useState<DetailTab>("scans");
  const [tabPage, setTabPage] = useState(1);
  const [tabTotalPages, setTabTotalPages] = useState(0);
  const [tabTotal, setTabTotal] = useState(0);
  const [tabLoading, setTabLoading] = useState(false);
  const [scans, setScans] = useState<InventoryScanItemDto[]>([]);
  const [missingCopies, setMissingCopies] = useState<InventoryMissingCopyDto[]>(
    [],
  );
  const [missingQuery, setMissingQuery] = useState("");
  const [missingQueryDraft, setMissingQueryDraft] = useState("");

  // Scanner & queue state
  const [scanInput, setScanInput] = useState("");
  const [scanWaiting, setScanWaiting] = useState(0);
  const [scanBanner, setScanBanner] = useState<ScanBanner | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const scanInputRef = useRef<HTMLInputElement>(null);
  const scanQueueRef = useRef(Promise.resolve());

  // Action feedback & modals
  const [pageFeedback, setPageFeedback] = useState<{
    tone: "success" | "warning" | "error";
    message: string;
  } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const createButtonRef = useRef<HTMLButtonElement>(null);

  const [closeDialog, setCloseDialog] = useState<"complete" | "cancel" | null>(
    null,
  );
  const [transitionBusy, setTransitionBusy] = useState(false);
  const [transitionError, setTransitionError] = useState<string | null>(null);

  const [selectedCopyIds, setSelectedCopyIds] = useState<Set<string>>(new Set());
  const [reconcileDialog, setReconcileDialog] = useState<{
    kind: ReconcileActionKind;
    copyIds: string[];
  } | null>(null);
  const [reconcileBusy, setReconcileBusy] = useState(false);
  const [reconcileError, setReconcileError] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);

  const isSessionClosed =
    activeSession?.status === "completed" ||
    activeSession?.status === "cancelled";

  // Load units & shelves once for scope selection and reconciliation dialogs
  useEffect(() => {
    let active = true;
    Promise.all([
      listUnits().catch(() => ({ items: [] })),
      listShelves({ includeInactive: false }).catch(() => ({
        items: [],
        unshelvedCopyCount: 0,
      })),
    ]).then(([uRes, sRes]) => {
      if (!active) return;
      setUnits(uRes.items);
      setShelves(sRes.items);
    });
    return () => {
      active = false;
    };
  }, []);

  const loadSessions = useCallback(async () => {
    setListLoading(true);
    setListError(null);
    try {
      const res = await listInventorySessions({
        page: listPage,
        limit: 20,
        status: statusFilter || undefined,
      });
      setSessions(res.items);
      setListTotalPages(res.meta.totalPages);
      setListTotal(res.meta.total);
    } catch (err) {
      setListError(formatApiError(err, "Sayım oturumları yüklenemedi."));
    } finally {
      setListLoading(false);
    }
  }, [listPage, statusFilter]);

  useEffect(() => {
    if (!activeSession) {
      void loadSessions();
    }
  }, [activeSession, loadSessions]);

  const loadTabData = useCallback(
    async (
      sessionId: string,
      tab: DetailTab,
      page: number,
      q: string,
    ) => {
      setTabLoading(true);
      try {
        if (tab === "missing") {
          const res = await listInventoryMissing(sessionId, {
            page,
            limit: 25,
            q: q || undefined,
          });
          setMissingCopies(res.items);
          setScans([]);
          setTabTotalPages(res.meta.totalPages);
          setTabTotal(res.meta.total);
        } else {
          const resultFilter: InventoryScanResult | undefined =
            tab === "scans"
              ? undefined
              : tab === "misplaced"
                ? "misplaced"
                : tab === "unexpected"
                  ? "unexpected_status"
                  : "unregistered";
          const res = await listInventoryScans(sessionId, {
            page,
            limit: 25,
            result: resultFilter,
          });
          setScans(res.items);
          setMissingCopies([]);
          setTabTotalPages(res.meta.totalPages);
          setTabTotal(res.meta.total);
        }
      } catch (err) {
        setPageFeedback({
          tone: "error",
          message: formatApiError(err, "Kayıtlar yüklenemedi."),
        });
      } finally {
        setTabLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!activeSession) return;
    setSelectedCopyIds(new Set());
    void loadTabData(activeSession.id, activeTab, tabPage, missingQuery);
  }, [activeSession?.id, activeTab, tabPage, missingQuery, loadTabData]);

  const refreshActiveSession = useCallback(
    async (sessionId: string) => {
      const [session] = await Promise.all([
        getInventorySession(sessionId),
        loadTabData(sessionId, activeTab, tabPage, missingQuery),
      ]);
      setActiveSession(session);
    },
    [activeTab, tabPage, missingQuery, loadTabData],
  );

  const openSession = async (session: InventorySessionDto) => {
    setPageFeedback(null);
    setScanBanner(null);
    setScanInput("");
    setActiveTab("scans");
    setTabPage(1);
    setMissingQuery("");
    setMissingQueryDraft("");
    setSelectedCopyIds(new Set());
    setActiveSession(session);
    try {
      const fresh = await getInventorySession(session.id);
      setActiveSession(fresh);
    } catch {
      // Keep the list copy if refresh fails transiently.
    }
  };

  const handleCreateSession = async (input: {
    title?: string;
    unitId?: string | null;
    shelfLocationId?: string | null;
  }) => {
    setCreateBusy(true);
    setCreateError(null);
    try {
      const created = await createInventorySession(input);
      setCreateOpen(false);
      await openSession(created);
      setPageFeedback({
        tone: "success",
        message: "Yeni sayım oturumu başlatıldı. Barkod okutmaya başlayabilirsiniz.",
      });
    } catch (err) {
      setCreateError(formatApiError(err, "Sayım oturumu başlatılamadı."));
    } finally {
      setCreateBusy(false);
    }
  };

  const handleTransition = async (
    action: "pause" | "resume" | "complete" | "cancel",
  ) => {
    if (!activeSession) return;
    setTransitionBusy(true);
    setTransitionError(null);
    try {
      const updated = await transitionInventorySession(activeSession.id, action);
      setActiveSession(updated);
      setCloseDialog(null);
      setPageFeedback({
        tone: action === "cancel" ? "warning" : "success",
        message:
          action === "pause"
            ? "Sayım oturumu duraklatıldı."
            : action === "resume"
              ? "Sayım oturumu sürdürüldü. Okutmaya devam edebilirsiniz."
              : action === "complete"
                ? "Sayım oturumu kapatıldı. Kitap kayıtları değiştirilmedi."
                : "Sayım oturumu iptal edildi. Kitap kayıtları değiştirilmedi.",
      });
      await loadTabData(updated.id, activeTab, tabPage, missingQuery);
    } catch (err) {
      const msg = formatApiError(err, "Oturum durumu güncellenemedi.");
      if (closeDialog) {
        setTransitionError(msg);
      } else {
        setPageFeedback({ tone: "error", message: msg });
      }
    } finally {
      setTransitionBusy(false);
    }
  };

  const processScan = useCallback(
    async (sessionId: string, rawCode: string) => {
      const localCheck = readInventoryScanLabel(rawCode);
      if (!localCheck.ok) {
        setScanBanner({
          tone: "error",
          title: localCheck.kind === "isbn" ? "ISBN Okutuldu" : "Geçersiz Barkod",
          code: localCheck.kind === "sensitive" ? "" : rawCode.trim().slice(0, 32),
          message: localCheck.message,
          copyId: null,
          canMoveToShelf: false,
          canRestoreFound: false,
        });
        return;
      }

      setScanWaiting((n) => n + 1);
      try {
        const res = await recordInventoryScan(sessionId, localCheck.assetNumber);
        setActiveSession((prev) =>
          prev && prev.id === sessionId ? { ...prev, summary: res.summary } : prev,
        );
        const s = res.scan;
        setScanBanner({
          tone: getScanResultTone(s.result),
          title: INVENTORY_SCAN_RESULT_LABELS_TR[s.result],
          code: s.scannedCode,
          message: `${s.materialTitle ? `${s.materialTitle} — ` : ""}${s.feedbackMessage}`,
          copyId: s.copyId,
          canMoveToShelf: Boolean(s.copyId && s.isMisplaced),
          canRestoreFound: Boolean(s.copyId && s.currentLoanStatus === "lost"),
        });
        if (activeTab === "scans" && tabPage === 1) {
          setScans((prev) => [s, ...prev].slice(0, 25));
          setTabTotal((t) => t + 1);
        } else {
          void loadTabData(sessionId, activeTab, tabPage, missingQuery);
        }
      } catch (err) {
        setScanBanner({
          tone: "error",
          title: "Okutma Kaydedilmedi",
          code: localCheck.assetNumber,
          message: formatApiError(err, "Barkod okutma kaydedilemedi."),
          copyId: null,
          canMoveToShelf: false,
          canRestoreFound: false,
        });
      } finally {
        setScanWaiting((n) => n - 1);
      }
    },
    [activeTab, tabPage, missingQuery, loadTabData],
  );

  const enqueueScan = useCallback(
    (code: string) => {
      if (!activeSession || activeSession.status !== "in_progress") return;
      if (!code.trim()) return;
      const sessionId = activeSession.id;
      scanQueueRef.current = scanQueueRef.current.then(() =>
        processScan(sessionId, code),
      );
    },
    [activeSession, processScan],
  );

  useBarcodeScanner({
    enabled:
      activeSession !== null &&
      activeSession.status === "in_progress" &&
      !cameraOpen &&
      !createOpen &&
      !closeDialog &&
      !reconcileDialog,
    onScan: (code) => {
      if (isDialogOpen()) return;
      enqueueScan(code);
    },
  });

  const handleScanFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const raw = scanInput;
    setScanInput("");
    enqueueScan(raw);
    scanInputRef.current?.focus();
  };

  const handleDownloadPdf = async (sessionId: string) => {
    setPdfBusy(true);
    setPageFeedback(null);
    try {
      const file = await downloadInventorySessionPdf(sessionId);
      triggerBrowserDownload(file);
    } catch (err) {
      setPageFeedback({
        tone: "error",
        message: formatApiError(err, "PDF raporu indirilemedi."),
      });
    } finally {
      setPdfBusy(false);
    }
  };

  const handleReconcileConfirm = async (targetShelfId?: string) => {
    if (!activeSession || !reconcileDialog) return;
    setReconcileBusy(true);
    setReconcileError(null);
    try {
      const res =
        reconcileDialog.kind === "mark_lost"
          ? await reconcileMarkLost(activeSession.id, reconcileDialog.copyIds)
          : reconcileDialog.kind === "move_shelf"
            ? await reconcileMoveToShelf(activeSession.id, {
                copyIds: reconcileDialog.copyIds,
                targetShelfId,
              })
            : await reconcileRestoreFound(
                activeSession.id,
                reconcileDialog.copyIds,
              );

      setActiveSession((prev) =>
        prev && prev.id === activeSession.id
          ? { ...prev, summary: res.summary }
          : prev,
      );
      setReconcileDialog(null);
      setSelectedCopyIds(new Set());
      setScanBanner(null);

      const skippedSuffix =
        res.skipped.length > 0
          ? ` (${res.skipped.length} nüsha atlandı: ${res.skipped[0]!.reason})`
          : "";
      setPageFeedback({
        tone: res.updatedIds.length > 0 ? "success" : "warning",
        message: `${res.updatedIds.length} nüsha güncellendi.${skippedSuffix}`,
      });
      await refreshActiveSession(activeSession.id);
    } catch (err) {
      setReconcileError(formatApiError(err, "Düzeltme işlemi uygulanamadı."));
    } finally {
      setReconcileBusy(false);
    }
  };

  const toggleCopySelection = (copyId: string) => {
    setSelectedCopyIds((prev) => {
      const next = new Set(prev);
      if (next.has(copyId)) next.delete(copyId);
      else next.add(copyId);
      return next;
    });
  };

  const handleMissingSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTabPage(1);
    setMissingQuery(missingQueryDraft.trim());
  };

  // ============================================================================
  // View 1: Session List
  // ============================================================================
  if (!activeSession) {
    return (
      <section
        aria-label="Envanter Sayımı"
        data-testid="inventory-sessions-page"
        className="space-y-4"
      >
        <div
          className="pb-2.5 border-b flex flex-wrap items-center justify-between gap-3"
          style={{ borderColor: "var(--farabi-border)" }}
        >
          <div>
            <h1 className="text-xl font-bold font-editorial tracking-tight">
              Envanter Sayımı
            </h1>
            <p
              className="text-xs mt-0.5"
              style={{ color: "var(--farabi-text-muted)" }}
            >
              Yıl sonu veya dönemsel raf sayımı başlatın, barkod okutarak
              farkları inceleyin ve onaylı düzeltme raporu alın.
            </p>
          </div>
          <button
            ref={createButtonRef}
            type="button"
            onClick={() => {
              setCreateError(null);
              setCreateOpen(true);
            }}
            data-testid="inventory-new-session-btn"
            className="farabi-btn-primary rounded px-3.5 py-2 text-sm font-bold cursor-pointer whitespace-nowrap"
          >
            Yeni Sayım Başlat
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor="inv-status-filter"
            className="text-xs font-semibold"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            Durum:
          </label>
          <select
            id="inv-status-filter"
            value={statusFilter}
            onChange={(e) => {
              setListPage(1);
              setStatusFilter(e.target.value as InventorySessionStatus | "");
            }}
            data-testid="inventory-status-filter"
            className="farabi-input rounded px-2.5 py-1 text-xs font-medium"
          >
            <option value="">Tümü</option>
            {INVENTORY_SESSION_STATUSES.map((status) => (
              <option key={status} value={status}>
                {INVENTORY_SESSION_STATUS_LABELS_TR[status]}
              </option>
            ))}
          </select>
        </div>

        {listError && (
          <div
            role="alert"
            className="rounded border p-3 text-sm font-medium"
            style={getToneStyles("error")}
          >
            {listError}
          </div>
        )}

        <div className="farabi-sheet overflow-x-auto">
          {listLoading ? (
            <p className="p-6 text-sm" role="status">
              Sayım oturumları yükleniyor…
            </p>
          ) : sessions.length === 0 ? (
            <p
              className="p-6 text-sm"
              style={{ color: "var(--farabi-text-muted)" }}
            >
              Henüz kayıtlı bir envanter sayım oturumu yok.
            </p>
          ) : (
            <table
              className="w-full text-left text-sm"
              data-testid="inventory-sessions-table"
            >
              <thead>
                <tr
                  className="border-b text-xs font-bold"
                  style={{
                    borderColor: "var(--farabi-border)",
                    backgroundColor: "var(--farabi-surface-subtle)",
                    color: "var(--farabi-text-muted)",
                  }}
                >
                  <th className="px-3 py-2.5">Oturum / Kapsam</th>
                  <th className="px-3 py-2.5">Durum</th>
                  <th className="px-3 py-2.5">Tarih</th>
                  <th className="px-3 py-2.5 text-right">Doğrulanan / Beklenen</th>
                  <th className="px-3 py-2.5 text-right">Eksik</th>
                  <th className="px-3 py-2.5 text-right">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((item) => (
                  <tr
                    key={item.id}
                    className="border-t"
                    style={{ borderColor: "var(--farabi-border)" }}
                  >
                    <td className="px-3 py-2.5">
                      <p className="font-semibold">
                        {item.title ?? "Envanter Sayımı"}
                      </p>
                      <p
                        className="text-xs"
                        style={{ color: "var(--farabi-text-muted)" }}
                      >
                        {item.scopeLabel}
                      </p>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className="inline-flex rounded border px-2 py-0.5 text-xs font-semibold whitespace-nowrap"
                        style={getToneStyles(getSessionStatusTone(item.status))}
                      >
                        {INVENTORY_SESSION_STATUS_LABELS_TR[item.status]}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-xs tabular-nums whitespace-nowrap">
                      {formatDateTimeTr(item.startedAt)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                      {item.summary.foundCount} / {item.summary.expectedCount}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap font-semibold">
                      {item.summary.missingCount}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => void openSession(item)}
                        data-testid={`inventory-open-${item.id}`}
                        className="farabi-btn-secondary rounded px-2.5 py-1 text-xs font-semibold cursor-pointer"
                      >
                        {item.status === "completed" ||
                        item.status === "cancelled"
                          ? "Özeti Gör"
                          : "Devam Et"}
                      </button>
                      <button
                        type="button"
                        disabled={pdfBusy}
                        onClick={() => void handleDownloadPdf(item.id)}
                        className="farabi-btn-secondary rounded px-2.5 py-1 text-xs font-semibold cursor-pointer"
                      >
                        PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <PaginationControls
          page={listPage}
          totalPages={listTotalPages}
          onPageChange={setListPage}
          disabled={listLoading}
          summary={`Toplam ${listTotal} sayım oturumu`}
          ariaLabel="Sayım oturumları sayfalama"
          testId="inventory-sessions-pagination"
        />

        {createOpen && (
          <CreateInventorySessionDialog
            units={units}
            shelves={shelves}
            busy={createBusy}
            error={createError}
            returnFocusRef={createButtonRef}
            onClose={() => setCreateOpen(false)}
            onSubmit={handleCreateSession}
          />
        )}
      </section>
    );
  }

  // ============================================================================
  // View 2: Active / Historical Session Workspace
  // ============================================================================
  const s = activeSession.summary;
  const selectableVisibleMissingIds = missingCopies.map((m) => m.copyId);
  const selectableVisibleMisplacedIds = scans
    .filter((sc) => sc.copyId !== null)
    .map((sc) => sc.copyId!);
  const selectableVisibleRestorableIds = scans
    .filter((sc) => sc.copyId !== null && sc.currentLoanStatus === "lost")
    .map((sc) => sc.copyId!);

  return (
    <section
      aria-label="Envanter Sayım Oturumu"
      data-testid="inventory-workspace"
      className="space-y-4"
    >
      {/* Print-only formal header */}
      <div className="hidden print:block border-b pb-3 mb-4">
        <p className="text-base font-bold">{schoolName}</p>
        <p className="text-sm font-bold">
          Kütüphane Envanter Sayım Tutanağı ve Özeti
        </p>
        <p className="text-xs mt-1">
          Oturum: {activeSession.title ?? "Envanter Sayımı"} · Kapsam:{" "}
          {activeSession.scopeLabel} · Durum:{" "}
          {INVENTORY_SESSION_STATUS_LABELS_TR[activeSession.status]}
        </p>
        <p className="text-xs">
          Başlangıç: {formatDateTimeTr(activeSession.startedAt)} · Kapanış:{" "}
          {formatDateTimeTr(activeSession.completedAt)} · Başlatan:{" "}
          {activeSession.startedByName}
        </p>
      </div>

      {/* Screen Header & Lifecycle Controls */}
      <div
        className="no-print pb-2.5 border-b flex flex-wrap items-start justify-between gap-3"
        style={{ borderColor: "var(--farabi-border)" }}
      >
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveSession(null);
                setScanBanner(null);
                setPageFeedback(null);
              }}
              data-testid="inventory-back-to-list"
              className="farabi-btn-secondary rounded px-2.5 py-1 text-xs font-semibold cursor-pointer"
            >
              ← Oturumlar
            </button>
            <span
              data-testid="inventory-session-status-badge"
              className="inline-flex rounded border px-2 py-0.5 text-xs font-bold"
              style={getToneStyles(getSessionStatusTone(activeSession.status))}
            >
              {INVENTORY_SESSION_STATUS_LABELS_TR[activeSession.status]}
            </span>
          </div>
          <h1 className="text-xl font-bold font-editorial tracking-tight break-words">
            {activeSession.title ?? "Envanter Sayımı"}
          </h1>
          <p className="text-xs" style={{ color: "var(--farabi-text-muted)" }}>
            Kapsam: <strong style={{ color: "var(--farabi-text)" }}>{activeSession.scopeLabel}</strong>
            {" · "}Başlangıç: {formatDateTimeTr(activeSession.startedAt)}
            {activeSession.completedAt &&
              ` · Kapanış: ${formatDateTimeTr(activeSession.completedAt)}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeSession.status === "in_progress" && (
            <button
              type="button"
              disabled={transitionBusy || scanWaiting > 0}
              onClick={() => void handleTransition("pause")}
              data-testid="inventory-pause-btn"
              className="farabi-btn-secondary rounded px-3 py-1.5 text-xs font-semibold cursor-pointer"
            >
              Duraklat
            </button>
          )}
          {activeSession.status === "paused" && (
            <button
              type="button"
              disabled={transitionBusy}
              onClick={() => void handleTransition("resume")}
              data-testid="inventory-resume-btn"
              className="farabi-btn-teal rounded px-3 py-1.5 text-xs font-bold cursor-pointer"
            >
              Sürdür
            </button>
          )}
          {!isSessionClosed && (
            <>
              <button
                type="button"
                disabled={transitionBusy || scanWaiting > 0}
                onClick={() => {
                  setTransitionError(null);
                  setCloseDialog("complete");
                }}
                data-testid="inventory-complete-btn"
                className="farabi-btn-primary rounded px-3 py-1.5 text-xs font-bold cursor-pointer"
              >
                Sayımı Kapat
              </button>
              <button
                type="button"
                disabled={transitionBusy || scanWaiting > 0}
                onClick={() => {
                  setTransitionError(null);
                  setCloseDialog("cancel");
                }}
                data-testid="inventory-cancel-btn"
                className="farabi-btn-danger rounded px-3 py-1.5 text-xs font-semibold cursor-pointer"
              >
                İptal Et
              </button>
            </>
          )}
          <button
            type="button"
            disabled={pdfBusy}
            onClick={() => void handleDownloadPdf(activeSession.id)}
            data-testid="inventory-pdf-btn"
            className="farabi-btn-secondary rounded px-3 py-1.5 text-xs font-semibold cursor-pointer"
          >
            {pdfBusy ? "Hazırlanıyor…" : "PDF Rapor"}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            data-testid="inventory-print-btn"
            className="farabi-btn-secondary rounded px-3 py-1.5 text-xs font-semibold cursor-pointer"
          >
            Yazdır
          </button>
        </div>
      </div>

      {pageFeedback && (
        <div
          role={pageFeedback.tone === "error" ? "alert" : "status"}
          data-testid="inventory-page-feedback"
          className="no-print rounded border p-3 text-sm font-medium"
          style={getToneStyles(pageFeedback.tone)}
        >
          {pageFeedback.message}
        </div>
      )}

      {/* KPI Summary Grid */}
      <div
        className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2"
        data-testid="inventory-summary-grid"
      >
        {(
          [
            ["Beklenen", s.expectedCount, "expected"],
            ["Doğrulanan", s.foundCount, "found"],
            ["Eksik", s.missingCount, "missing"],
            ["Ödünçte", s.onLoanCount, "on-loan"],
            ["Yanlış Raf", s.misplacedCount, "misplaced"],
            ["Beklenmeyen", s.unexpectedStatusCount, "unexpected"],
            ["Kayıtsız", s.unregisteredCount, "unregistered"],
          ] as const
        ).map(([label, value, id]) => (
          <div
            key={id}
            data-testid={`inventory-kpi-${id}`}
            className="farabi-sheet px-3 py-2"
          >
            <p
              className="text-[11px] font-semibold"
              style={{ color: "var(--farabi-text-muted)" }}
            >
              {label}
            </p>
            <p className="text-lg font-bold tabular-nums">{value}</p>
          </div>
        ))}
      </div>

      {/* Fast Barcode Scanner Bar */}
      {!isSessionClosed && (
        <div className="no-print farabi-sheet p-4 space-y-3">
          {activeSession.status === "paused" ? (
            <p
              role="status"
              data-testid="inventory-paused-notice"
              className="text-sm font-semibold"
              style={{ color: "var(--warning-fg)" }}
            >
              Sayım oturumu duraklatıldı. Yeni barkod okutmak için “Sürdür”
              düğmesine basın.
            </p>
          ) : (
            <form onSubmit={handleScanFormSubmit} className="space-y-2">
              <label
                htmlFor="inventory-scan-input"
                className="block text-sm font-bold"
              >
                Demirbaş Barkodu Okut
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id="inventory-scan-input"
                  ref={scanInputRef}
                  type="text"
                  autoFocus
                  autoComplete="off"
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  placeholder="Barkod okuyucu ile okutun veya demirbaş no yazın (örn. FRB-000001)"
                  data-testid="inventory-scan-input"
                  className="farabi-input flex-1 min-w-52 rounded px-3 py-2 text-sm font-mono"
                />
                <button
                  type="button"
                  onClick={() => setCameraOpen(true)}
                  data-testid="inventory-camera-btn"
                  className="farabi-btn-secondary rounded px-3 py-2 text-sm font-semibold cursor-pointer"
                >
                  Kamera
                </button>
                <button
                  type="submit"
                  disabled={!scanInput.trim()}
                  data-testid="inventory-scan-submit"
                  className="farabi-btn-primary rounded px-4 py-2 text-sm font-bold cursor-pointer"
                >
                  Kaydet
                </button>
              </div>
              {scanWaiting > 0 && (
                <p
                  role="status"
                  className="text-xs font-semibold tabular-nums"
                  style={{ color: "var(--farabi-text-muted)" }}
                >
                  {scanWaiting} okutma sırada…
                </p>
              )}
            </form>
          )}

          {scanBanner && (
            <div
              role={scanBanner.tone === "error" ? "alert" : "status"}
              data-testid="inventory-scan-banner"
              className="rounded border-2 p-3 flex flex-wrap items-center justify-between gap-3"
              style={getToneStyles(scanBanner.tone)}
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-bold">
                  {scanBanner.title}
                  {scanBanner.code ? ` · ${scanBanner.code}` : ""}
                </p>
                <p className="text-sm">{scanBanner.message}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {scanBanner.canMoveToShelf && scanBanner.copyId && (
                  <button
                    type="button"
                    onClick={() => {
                      setReconcileError(null);
                      setReconcileDialog({
                        kind: "move_shelf",
                        copyIds: [scanBanner.copyId!],
                      });
                    }}
                    data-testid="inventory-banner-move-shelf"
                    className="farabi-btn-secondary rounded px-3 py-1 text-xs font-bold cursor-pointer"
                  >
                    Hedef Rafa Taşı
                  </button>
                )}
                {scanBanner.canRestoreFound && scanBanner.copyId && (
                  <button
                    type="button"
                    onClick={() => {
                      setReconcileError(null);
                      setReconcileDialog({
                        kind: "restore_found",
                        copyIds: [scanBanner.copyId!],
                      });
                    }}
                    data-testid="inventory-banner-restore-found"
                    className="farabi-btn-secondary rounded px-3 py-1 text-xs font-bold cursor-pointer"
                  >
                    Bulundu Olarak Geri Al
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Discrepancy Tabs */}
      <div
        role="tablist"
        aria-label="Sayım Kayıt Sekmeleri"
        className="no-print flex flex-wrap gap-1.5 border-b pb-2"
        style={{ borderColor: "var(--farabi-border)" }}
      >
        {(
          [
            ["scans", `Tüm Okutmalar (${s.totalScanEvents})`],
            ["missing", `Eksikler (${s.missingCount})`],
            ["misplaced", `Yanlış Raf (${s.misplacedCount})`],
            ["unexpected", `Beklenmeyen (${s.unexpectedStatusCount})`],
            ["unregistered", `Kayıtsız (${s.unregisteredCount})`],
          ] as const
        ).map(([id, label]) => {
          const selected = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => {
                setActiveTab(id);
                setTabPage(1);
                setSelectedCopyIds(new Set());
              }}
              data-testid={`inventory-tab-${id}`}
              className="rounded border px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
              style={
                selected
                  ? {
                      backgroundColor: "var(--farabi-primary-soft)",
                      borderColor: "var(--farabi-primary)",
                      color: "var(--farabi-primary-text)",
                    }
                  : {
                      backgroundColor: "var(--farabi-surface)",
                      borderColor: "var(--farabi-border-control)",
                      color: "var(--farabi-text)",
                    }
              }
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Tab Filter / Batch Actions */}
      {activeTab === "missing" && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2">
          <form
            onSubmit={handleMissingSearchSubmit}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              type="text"
              value={missingQueryDraft}
              onChange={(e) => setMissingQueryDraft(e.target.value)}
              placeholder="Demirbaş no veya eser adı ara"
              aria-label="Eksik nüshalarda ara"
              data-testid="inventory-missing-search"
              className="farabi-input rounded px-3 py-1.5 text-xs w-60"
            />
            <button
              type="submit"
              className="farabi-btn-secondary rounded px-3 py-1.5 text-xs font-semibold cursor-pointer"
            >
              Ara
            </button>
          </form>

          {!isSessionClosed && (
            <button
              type="button"
              disabled={selectedCopyIds.size === 0}
              onClick={() => {
                setReconcileError(null);
                setReconcileDialog({
                  kind: "mark_lost",
                  copyIds: [...selectedCopyIds],
                });
              }}
              data-testid="inventory-mark-lost-btn"
              className="farabi-btn-danger rounded px-3 py-1.5 text-xs font-bold cursor-pointer"
            >
              Seçilenleri Kayıp İşaretle ({selectedCopyIds.size})
            </button>
          )}
        </div>
      )}

      {!isSessionClosed && activeTab === "misplaced" && (
        <div className="no-print flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={selectedCopyIds.size === 0}
            onClick={() => {
              setReconcileError(null);
              setReconcileDialog({
                kind: "move_shelf",
                copyIds: [...selectedCopyIds],
              });
            }}
            data-testid="inventory-move-shelf-btn"
            className="farabi-btn-primary rounded px-3 py-1.5 text-xs font-bold cursor-pointer"
          >
            Seçilenleri Rafa Taşı ({selectedCopyIds.size})
          </button>
        </div>
      )}

      {!isSessionClosed && activeTab === "unexpected" && (
        <div className="no-print flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={selectedCopyIds.size === 0}
            onClick={() => {
              setReconcileError(null);
              setReconcileDialog({
                kind: "restore_found",
                copyIds: [...selectedCopyIds],
              });
            }}
            data-testid="inventory-restore-found-btn"
            className="farabi-btn-teal rounded px-3 py-1.5 text-xs font-bold cursor-pointer"
          >
            Seçilenleri Bulundu Olarak Geri Al ({selectedCopyIds.size})
          </button>
        </div>
      )}

      {/* Table */}
      <div className="farabi-sheet overflow-x-auto">
        {tabLoading ? (
          <p className="p-6 text-sm" role="status">
            Kayıtlar yükleniyor…
          </p>
        ) : activeTab === "missing" ? (
          missingCopies.length === 0 ? (
            <p
              className="p-6 text-sm"
              style={{ color: "var(--farabi-text-muted)" }}
            >
              Bu kapsamda eksik (okutulmamış) nüsha görünmüyor.
            </p>
          ) : (
            <table
              className="w-full text-left text-sm"
              data-testid="inventory-missing-table"
            >
              <thead>
                <tr
                  className="border-b text-xs font-bold"
                  style={{
                    borderColor: "var(--farabi-border)",
                    backgroundColor: "var(--farabi-surface-subtle)",
                    color: "var(--farabi-text-muted)",
                  }}
                >
                  {!isSessionClosed && (
                    <th className="px-3 py-2 w-8 no-print">
                      <input
                        type="checkbox"
                        aria-label="Bu sayfadaki eksik nüshaları seç"
                        checked={
                          selectableVisibleMissingIds.length > 0 &&
                          selectableVisibleMissingIds.every((id) =>
                            selectedCopyIds.has(id),
                          )
                        }
                        onChange={(e) =>
                          setSelectedCopyIds(
                            e.target.checked
                              ? new Set(selectableVisibleMissingIds)
                              : new Set(),
                          )
                        }
                      />
                    </th>
                  )}
                  <th className="px-3 py-2">Demirbaş No</th>
                  <th className="px-3 py-2">Eser Adı</th>
                  <th className="px-3 py-2">Birim / Raf</th>
                  <th className="px-3 py-2">Durum</th>
                </tr>
              </thead>
              <tbody>
                {missingCopies.map((item) => (
                  <tr
                    key={item.copyId}
                    className="border-t"
                    style={{ borderColor: "var(--farabi-border)" }}
                  >
                    {!isSessionClosed && (
                      <td className="px-3 py-2 no-print">
                        <input
                          type="checkbox"
                          aria-label={`${item.assetNumber} nüshasını seç`}
                          checked={selectedCopyIds.has(item.copyId)}
                          onChange={() => toggleCopySelection(item.copyId)}
                          data-testid={`missing-check-${item.assetNumber}`}
                        />
                      </td>
                    )}
                    <td className="px-3 py-2 font-mono font-semibold whitespace-nowrap">
                      {item.assetNumber}
                    </td>
                    <td className="px-3 py-2">
                      <p className="font-medium">{item.materialTitle}</p>
                      {item.materialAuthor && (
                        <p
                          className="text-xs"
                          style={{ color: "var(--farabi-text-muted)" }}
                        >
                          {item.materialAuthor}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs whitespace-nowrap">
                      {item.unitName}
                      {item.shelfCode ? ` · Raf ${item.shelfCode}` : " · Rafsız"}
                    </td>
                    <td className="px-3 py-2 text-xs whitespace-nowrap">
                      {COPY_LOAN_STATUS_LABELS_TR[item.loanStatus]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        ) : scans.length === 0 ? (
          <p
            className="p-6 text-sm"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            Bu sekmede henüz okutma kaydı yok.
          </p>
        ) : (
          <table
            className="w-full text-left text-sm"
            data-testid="inventory-scans-table"
          >
            <thead>
              <tr
                className="border-b text-xs font-bold"
                style={{
                  borderColor: "var(--farabi-border)",
                  backgroundColor: "var(--farabi-surface-subtle)",
                  color: "var(--farabi-text-muted)",
                }}
              >
                {!isSessionClosed &&
                  (activeTab === "misplaced" || activeTab === "unexpected") && (
                    <th className="px-3 py-2 w-8 no-print">
                      <input
                        type="checkbox"
                        aria-label="Bu sayfadaki nüshaları seç"
                        checked={
                          (activeTab === "misplaced"
                            ? selectableVisibleMisplacedIds
                            : selectableVisibleRestorableIds
                          ).length > 0 &&
                          (activeTab === "misplaced"
                            ? selectableVisibleMisplacedIds
                            : selectableVisibleRestorableIds
                          ).every((id) => selectedCopyIds.has(id))
                        }
                        onChange={(e) =>
                          setSelectedCopyIds(
                            e.target.checked
                              ? new Set(
                                  activeTab === "misplaced"
                                    ? selectableVisibleMisplacedIds
                                    : selectableVisibleRestorableIds,
                                )
                              : new Set(),
                          )
                        }
                      />
                    </th>
                  )}
                <th className="px-3 py-2">Demirbaş No</th>
                <th className="px-3 py-2">Eser / Açıklama</th>
                <th className="px-3 py-2">Sonuç</th>
                <th className="px-3 py-2">Konum</th>
                <th className="px-3 py-2">Zaman</th>
              </tr>
            </thead>
            <tbody>
              {scans.map((scan) => {
                const canSelectMisplaced =
                  activeTab === "misplaced" && scan.copyId !== null;
                const canSelectRestorable =
                  activeTab === "unexpected" &&
                  scan.copyId !== null &&
                  scan.currentLoanStatus === "lost";
                return (
                  <tr
                    key={scan.id}
                    className="border-t"
                    style={{ borderColor: "var(--farabi-border)" }}
                  >
                    {!isSessionClosed &&
                      (activeTab === "misplaced" ||
                        activeTab === "unexpected") && (
                        <td className="px-3 py-2 no-print">
                          {(canSelectMisplaced || canSelectRestorable) && (
                            <input
                              type="checkbox"
                              aria-label={`${scan.scannedCode} nüshasını seç`}
                              checked={selectedCopyIds.has(scan.copyId!)}
                              onChange={() => toggleCopySelection(scan.copyId!)}
                              data-testid={`scan-check-${scan.scannedCode}`}
                            />
                          )}
                        </td>
                      )}
                    <td className="px-3 py-2 font-mono font-semibold whitespace-nowrap">
                      {scan.scannedCode}
                    </td>
                    <td className="px-3 py-2">
                      <p className="font-medium">
                        {scan.materialTitle ?? "Kayıtlı eser bulunamadı"}
                      </p>
                      <p
                        className="text-xs"
                        style={{ color: "var(--farabi-text-muted)" }}
                      >
                        {scan.feedbackMessage}
                      </p>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span
                        className="inline-flex rounded border px-2 py-0.5 text-xs font-semibold"
                        style={getToneStyles(getScanResultTone(scan.result))}
                      >
                        {INVENTORY_SCAN_RESULT_LABELS_TR[scan.result]}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-xs whitespace-nowrap">
                      {scan.currentUnitName ?? scan.copyUnitNameAtScan ?? "—"}
                      {(scan.currentShelfCode ?? scan.copyShelfCodeAtScan)
                        ? ` · Raf ${scan.currentShelfCode ?? scan.copyShelfCodeAtScan}`
                        : ""}
                    </td>
                    <td className="px-3 py-2 text-xs tabular-nums whitespace-nowrap">
                      {formatDateTimeTr(scan.scannedAt)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <PaginationControls
        page={tabPage}
        totalPages={tabTotalPages}
        onPageChange={setTabPage}
        disabled={tabLoading}
        summary={`Toplam ${tabTotal} kayıt`}
        ariaLabel="Sayım kayıtları sayfalama"
        testId="inventory-tab-pagination"
      />

      {/* Print-only sign-off block */}
      <div className="hidden print:grid grid-cols-2 gap-8 pt-8 mt-8 border-t text-xs">
        <div>
          <p className="font-bold">Kütüphane Sorumlusu</p>
          <p className="mt-8">Ad Soyad / İmza: ______________________</p>
        </div>
        <div>
          <p className="font-bold">Okul Müdürü</p>
          <p className="mt-8">Ad Soyad / İmza: ______________________</p>
        </div>
      </div>

      {closeDialog && (
        <CloseInventorySessionDialog
          action={closeDialog}
          missingCount={s.missingCount}
          busy={transitionBusy}
          error={transitionError}
          onClose={() => setCloseDialog(null)}
          onConfirm={() => void handleTransition(closeDialog)}
        />
      )}

      {reconcileDialog && (
        <ReconcileConfirmDialog
          kind={reconcileDialog.kind}
          count={reconcileDialog.copyIds.length}
          shelves={shelves}
          units={units}
          defaultTargetShelfId={activeSession.shelfLocationId}
          busy={reconcileBusy}
          error={reconcileError}
          onClose={() => setReconcileDialog(null)}
          onConfirm={(targetShelfId) =>
            void handleReconcileConfirm(targetShelfId)
          }
        />
      )}

      <CameraBarcodeScannerModal
        open={cameraOpen}
        title="Sayım Barkodu Okut"
        hint="Kütüphane etiketindeki demirbaş barkodunu çerçeve içine hizalayın."
        onDetected={(value) => {
          setCameraOpen(false);
          enqueueScan(value);
        }}
        onClose={() => setCameraOpen(false)}
      />
    </section>
  );
}
