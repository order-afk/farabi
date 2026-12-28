import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type {
  IssueStudentCardsPdfRequest,
  StudentDetailDto,
  StudentPasswordResetResponse,
} from "@farabi/shared";
import { ApiClientError, formatApiError } from "../lib/api-client";
import {
  bulkDeactivateStudents,
  createStudent,
  downloadStudentCardsPdf,
  issueAndDownloadStudentCardsPdf,
  issueStudentCard,
  listStudents,
  resetStudentPassword,
  revokeStudentCard,
  updateStudent,
} from "../lib/students-client";
import { isAbortError } from "../lib/pagination";
import { triggerBrowserDownload } from "../lib/transfer-client";
import { MoreHorizontalIcon } from "./Icons";
import { ModalDialog } from "./ModalDialog";
import { OneTimeCredentials } from "./OneTimeCredentials";
import { PaginationControls } from "./PaginationControls";
import StudentBulkImportPanel from "./StudentBulkImportPanel";

const PAGE_SIZE = 25;

type ActiveFilter = "all" | "true" | "false";

interface IssuedBannerState {
  studentId: string;
  studentName: string;
  schoolNumber: string;
  maskedToken: string;
  issuedAt: string;
}

function formatTurkishDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

export default function StudentsPage() {
  const [students, setStudents] = useState<StudentDetailDto[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);

  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [gradeFilter, setGradeFilter] = useState("");
  const [sectionFilter, setSectionFilter] = useState("");
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>("all");

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [gradeSections, setGradeSections] = useState<string[]>([]);
  const [cardPdfGradeSection, setCardPdfGradeSection] = useState("");
  const [showImportPanel, setShowImportPanel] = useState(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [issuedBanner, setIssuedBanner] = useState<IssuedBannerState | null>(
    null,
  );

  // Create form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newSchoolNumber, setNewSchoolNumber] = useState("");
  const [newFullName, setNewFullName] = useState("");
  const [newGrade, setNewGrade] = useState("");
  const [newSection, setNewSection] = useState("");
  const [creating, setCreating] = useState(false);

  // Edit panel state
  const [editingStudent, setEditingStudent] = useState<StudentDetailDto | null>(
    null,
  );
  const [editSchoolNumber, setEditSchoolNumber] = useState("");
  const [editFullName, setEditFullName] = useState("");
  const [editGrade, setEditGrade] = useState("");
  const [editSection, setEditSection] = useState("");
  const [editIsActive, setEditIsActive] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);

  // Row / PDF busy indicators
  const [busyStudentId, setBusyStudentId] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [issuingCardCodesPdf, setIssuingCardCodesPdf] = useState(false);

  // Reprint confirmation modal state (shown when target students already have a 6-digit card code)
  const [reprintConfirm, setReprintConfirm] = useState<{
    payload: IssueStudentCardsPdfRequest;
    alreadyIssuedCount: number;
    totalCount: number;
    label: string;
    returnToMenu: boolean;
  } | null>(null);
  const [reprintError, setReprintError] = useState<string | null>(null);
  const issueActionButtonRef = useRef<HTMLButtonElement | null>(null);

  // Bulk class/section deactivation modal state
  const [showBulkDeactivateModal, setShowBulkDeactivateModal] = useState(false);
  const [bulkDeactivateScope, setBulkDeactivateScope] = useState<
    "gradeSection" | "grade"
  >("gradeSection");
  const [bulkDeactivateGradeSection, setBulkDeactivateGradeSection] =
    useState("");
  const [bulkDeactivateGrade, setBulkDeactivateGrade] = useState("");
  const [bulkDeactivating, setBulkDeactivating] = useState(false);
  const [bulkDeactivateError, setBulkDeactivateError] = useState<string | null>(
    null,
  );
  const bulkDeactivateTriggerRef = useRef<HTMLButtonElement | null>(null);

  // Compact row actions popover menu state (fixed-positioned to avoid clipping inside overflow-x-auto)
  const [openMenu, setOpenMenu] = useState<{
    student: StudentDetailDto;
    top: number;
    right: number;
    openUp: boolean;
  } | null>(null);
  const menuPopoverRef = useRef<HTMLDivElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);

  // One-time student password reset modal state (cleared immediately on close/unmount)
  const [resetTarget, setResetTarget] = useState<StudentDetailDto | null>(null);
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetResult, setResetResult] =
    useState<StudentPasswordResetResponse | null>(null);

  // Synchronous action locks to prevent double-submit on slow HDD/legacy PCs
  const createLockRef = useRef(false);
  const editLockRef = useRef(false);
  const cardActionLockRef = useRef(false);
  const pdfLockRef = useRef(false);
  const issueCardCodesPdfLockRef = useRef(false);
  const bulkDeactivateLockRef = useRef(false);
  const resetLockRef = useRef(false);
  const latestLoadRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const closeResetModal = useCallback(() => {
    setResetTarget(null);
    setResetResult(null);
    setResetError(null);
    setResetSubmitting(false);
  }, []);

  const closeReprintModal = useCallback(() => {
    setReprintConfirm(null);
    setReprintError(null);
  }, []);

  const closeBulkDeactivateModal = useCallback(() => {
    setShowBulkDeactivateModal(false);
    setBulkDeactivateError(null);
    setBulkDeactivating(false);
  }, []);

  useEffect(() => {
    return () => {
      // Ensure temporary credentials are cleared on unmount.
      setResetResult(null);
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!openMenu) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenu(null);
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        menuPopoverRef.current &&
        target &&
        !menuPopoverRef.current.contains(target) &&
        !target.closest('[data-testid="student-row-actions-btn"]')
      ) {
        setOpenMenu(null);
      }
    };
    const onScrollOrResize = () => setOpenMenu(null);

    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [openMenu]);

  const loadStudents = useCallback(async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const loadId = ++latestLoadRef.current;
    const isLatest = () =>
      loadId === latestLoadRef.current && !controller.signal.aborted;

    setOpenMenu(null);
    setLoading(true);
    setErrorMessage(null);
    try {
      const response = await listStudents(
        {
          page,
          limit: PAGE_SIZE,
          q: appliedQuery || undefined,
          grade: gradeFilter.trim() || undefined,
          section: sectionFilter.trim() || undefined,
          isActive: activeFilter,
        },
        { signal: controller.signal },
      );
      if (!isLatest()) return;
      setStudents(response.items);
      setTotal(response.meta.total);
      setTotalPages(response.meta.totalPages);
      if (page > 1 && page > response.meta.totalPages) {
        setPage(Math.max(1, response.meta.totalPages));
      }
      if (response.gradeSections) {
        setGradeSections(response.gradeSections);
      }
      setSelectedIds((prev) => {
        if (prev.size === 0) {
          return prev;
        }
        const visibleIds = new Set(response.items.map((s) => s.id));
        const next = new Set<string>();
        for (const id of prev) {
          if (visibleIds.has(id)) {
            next.add(id);
          }
        }
        return next;
      });
    } catch (err) {
      if (!isLatest() || isAbortError(err)) return;
      setErrorMessage(formatApiError(err, "Öğrenci listesi yüklenemedi."));
    } finally {
      if (isLatest()) {
        setLoading(false);
      }
    }
  }, [page, appliedQuery, gradeFilter, sectionFilter, activeFilter]);

  useEffect(() => {
    void loadStudents();
  }, [loadStudents]);

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPage(1);
    setAppliedQuery(searchInput.trim());
  };

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (createLockRef.current) {
      return;
    }
    createLockRef.current = true;
    setCreating(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const created = await createStudent({
        schoolNumber: newSchoolNumber.trim(),
        fullName: newFullName.trim(),
        grade: newGrade.trim(),
        section: newSection.trim(),
      });
      setNewSchoolNumber("");
      setNewFullName("");
      setNewGrade("");
      setNewSection("");
      setShowCreateForm(false);
      setStatusMessage(
        `${created.fullName} (${created.schoolNumber}) öğrenci kaydı eklendi.`,
      );
      setPage(1);
      await loadStudents();
    } catch (err) {
      setErrorMessage(formatApiError(err, "Öğrenci kaydı oluşturulamadı."));
    } finally {
      createLockRef.current = false;
      setCreating(false);
    }
  };

  const openEditPanel = (student: StudentDetailDto) => {
    setEditingStudent(student);
    setEditSchoolNumber(student.schoolNumber);
    setEditFullName(student.fullName);
    setEditGrade(student.grade);
    setEditSection(student.section);
    setEditIsActive(student.isActive);
    setErrorMessage(null);
    setStatusMessage(null);
  };

  const handleEditSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingStudent || editLockRef.current) {
      return;
    }
    editLockRef.current = true;
    setSavingEdit(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const updated = await updateStudent(editingStudent.id, {
        schoolNumber: editSchoolNumber.trim(),
        fullName: editFullName.trim(),
        grade: editGrade.trim(),
        section: editSection.trim(),
        isActive: editIsActive,
      });
      setEditingStudent(null);
      setStatusMessage(
        `${updated.fullName} (${updated.schoolNumber}) bilgileri güncellendi.`,
      );
      await loadStudents();
    } catch (err) {
      setErrorMessage(
        formatApiError(err, "Öğrenci bilgileri güncellenemedi."),
      );
    } finally {
      editLockRef.current = false;
      setSavingEdit(false);
    }
  };

  const handleIssueCard = async (student: StudentDetailDto) => {
    if (cardActionLockRef.current) {
      return;
    }
    cardActionLockRef.current = true;
    setBusyStudentId(student.id);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const issued = await issueStudentCard(student.id);
      setIssuedBanner({
        studentId: student.id,
        studentName: student.fullName,
        schoolNumber: student.schoolNumber,
        maskedToken: issued.card.maskedToken,
        issuedAt: issued.card.issuedAt,
      });
      await loadStudents();
    } catch (err) {
      setErrorMessage(
        formatApiError(err, "Öğrenci kütüphane kartı üretilemedi."),
      );
    } finally {
      cardActionLockRef.current = false;
      setBusyStudentId(null);
    }
  };

  const handleRevokeCard = async (student: StudentDetailDto) => {
    if (!student.activeCard || cardActionLockRef.current) {
      return;
    }
    cardActionLockRef.current = true;
    setBusyStudentId(student.id);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await revokeStudentCard(student.id, student.activeCard.id);
      if (issuedBanner?.studentId === student.id) {
        setIssuedBanner(null);
      }
      setStatusMessage(
        `${student.fullName} (${student.schoolNumber}) adlı öğrencinin kütüphane kartı iptal edildi.`,
      );
      await loadStudents();
    } catch (err) {
      setErrorMessage(
        formatApiError(err, "Öğrenci kütüphane kartı iptal edilemedi."),
      );
    } finally {
      cardActionLockRef.current = false;
      setBusyStudentId(null);
    }
  };

  const openResetModal = (student: StudentDetailDto) => {
    setResetTarget(student);
    setResetResult(null);
    setResetError(null);
  };

  const handleConfirmResetPassword = async () => {
    if (!resetTarget || resetLockRef.current) {
      return;
    }
    resetLockRef.current = true;
    setResetSubmitting(true);
    setResetError(null);
    try {
      const response = await resetStudentPassword(resetTarget.id);
      setResetResult(response);
    } catch (err) {
      setResetError(formatApiError(err, "Öğrenci parolası sıfırlanamadı."));
    } finally {
      resetLockRef.current = false;
      setResetSubmitting(false);
    }
  };

  const handleDownloadCardsPdf = async (specificStudentIds?: string[]) => {
    if (pdfLockRef.current) {
      return;
    }
    pdfLockRef.current = true;
    setDownloadingPdf(true);
    setErrorMessage(null);
    try {
      const payload =
        specificStudentIds && specificStudentIds.length > 0
          ? { studentIds: specificStudentIds }
          : selectedIds.size > 0
            ? { studentIds: [...selectedIds] }
            : cardPdfGradeSection
              ? { gradeSection: cardPdfGradeSection }
              : {
                  grade: gradeFilter.trim() || undefined,
                  section: sectionFilter.trim() || undefined,
                };

      const file = await downloadStudentCardsPdf(payload);
      triggerBrowserDownload(file);
      setStatusMessage(`Kart PDF dosyası indirildi: ${file.filename}`);
    } catch (err) {
      setErrorMessage(
        formatApiError(
          err,
          "Öğrenci kütüphane kartı PDF dosyası oluşturulamadı.",
        ),
      );
    } finally {
      pdfLockRef.current = false;
      setDownloadingPdf(false);
    }
  };

  const executeIssueCardCodesPdf = async (
    payload: IssueStudentCardsPdfRequest,
    label: string,
    returnToMenu = false,
  ) => {
    if (issueCardCodesPdfLockRef.current) {
      return;
    }
    issueCardCodesPdfLockRef.current = true;
    setIssuingCardCodesPdf(true);
    setErrorMessage(null);
    setReprintError(null);
    try {
      const file = await issueAndDownloadStudentCardsPdf(payload);
      triggerBrowserDownload(file);
      setReprintConfirm(null);
      setStatusMessage(
        `${label} için A4 2×5 kütüphane kartı PDF dosyası üretildi ve indirildi: ${file.filename}`,
      );
      await loadStudents();
    } catch (err) {
      if (
        err instanceof ApiClientError &&
        err.status === 409 &&
        err.code === "CARD_CODE_REPRINT_CONFIRMATION_REQUIRED" &&
        !payload.confirmReprint
      ) {
        const details =
          typeof err.details === "object" && err.details !== null
            ? (err.details as {
                alreadyIssuedCount?: number;
                totalCount?: number;
              })
            : {};
        const alreadyIssuedCount =
          typeof details.alreadyIssuedCount === "number"
            ? details.alreadyIssuedCount
            : 1;
        const totalCount =
          typeof details.totalCount === "number"
            ? details.totalCount
            : alreadyIssuedCount;
        setReprintConfirm({
          payload: { ...payload, confirmReprint: true },
          alreadyIssuedCount,
          totalCount,
          label,
          returnToMenu,
        });
      } else if (payload.confirmReprint) {
        setReprintError(
          formatApiError(
            err,
            "Öğrenci kütüphane kartı PDF dosyası oluşturulamadı.",
          ),
        );
      } else {
        setErrorMessage(
          formatApiError(
            err,
            "Öğrenci kütüphane kartı PDF dosyası oluşturulamadı.",
          ),
        );
      }
    } finally {
      issueCardCodesPdfLockRef.current = false;
      setIssuingCardCodesPdf(false);
    }
  };

  const handleBulkDeactivateSubmit = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    if (bulkDeactivateLockRef.current) {
      return;
    }
    const payload =
      bulkDeactivateScope === "gradeSection"
        ? { gradeSection: bulkDeactivateGradeSection.trim() || undefined }
        : { grade: bulkDeactivateGrade.trim() || undefined };

    if (!payload.gradeSection && !payload.grade) {
      setBulkDeactivateError(
        "Pasife alınacak sınıf veya sınıf/şube seçilmelidir.",
      );
      return;
    }

    bulkDeactivateLockRef.current = true;
    setBulkDeactivating(true);
    setBulkDeactivateError(null);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await bulkDeactivateStudents(payload);
      const classLabel = result.section
        ? `${result.grade}/${result.section}`
        : `${result.grade}. sınıf`;
      setShowBulkDeactivateModal(false);
      setBulkDeactivateGradeSection("");
      setBulkDeactivateGrade("");
      setStatusMessage(
        `${classLabel} toplu pasife alma tamamlandı: ${result.deactivatedCount} öğrenci pasife alındı, ${result.revokedCardsCount} kart iptal edildi.`,
      );
      setPage(1);
      await loadStudents();
    } catch (err) {
      setBulkDeactivateError(
        formatApiError(err, "Sınıf toplu pasife alma işlemi tamamlanamadı."),
      );
    } finally {
      bulkDeactivateLockRef.current = false;
      setBulkDeactivating(false);
    }
  };

  const toggleSelectStudent = (studentId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) {
        next.delete(studentId);
      } else {
        next.add(studentId);
      }
      return next;
    });
  };

  const allVisibleSelected =
    students.length > 0 && students.every((s) => selectedIds.has(s.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(students.map((s) => s.id)));
    }
  };

  return (
    <section aria-label="Öğrenciler ve Kütüphane Kartları" className="space-y-4">
      <div
        className="flex flex-wrap items-start justify-between gap-3 border-b pb-3"
        style={{ borderColor: "var(--farabi-border)" }}
      >
        <div>
          <h1 className="text-xl font-bold font-editorial tracking-tight">
            Öğrenciler
          </h1>
          <p
            className="text-sm mt-0.5"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            Öğrenci kayıtları, kütüphane kartı yönetimi ve A4 kart PDF çıktısı.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          <select
            aria-label="Kart PDF sınıf/şube filtresi"
            data-testid="students-cards-pdf-class-select"
            value={cardPdfGradeSection}
            onChange={(e) => setCardPdfGradeSection(e.target.value)}
            disabled={selectedIds.size > 0}
            className="farabi-input px-2.5 py-1.5 text-sm"
          >
            <option value="">Tüm Aktif Öğrenciler</option>
            {gradeSections.map((gs) => (
              <option key={gs} value={gs}>
                {gs}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={downloadingPdf}
            onClick={() => void handleDownloadCardsPdf()}
            data-testid="students-cards-pdf-btn"
            className="farabi-btn-secondary px-3 py-1.5 text-sm tabular-nums"
          >
            {downloadingPdf
              ? "PDF Hazırlanıyor..."
              : selectedIds.size > 0
                ? `Seçili Kart PDF İndir (${selectedIds.size})`
                : cardPdfGradeSection
                  ? `${cardPdfGradeSection} Kart PDF İndir`
                  : "Seçili / Sınıf Kart PDF İndir"}
          </button>

          <button
            type="button"
            disabled={issuingCardCodesPdf}
            onClick={(e) => {
              issueActionButtonRef.current = e.currentTarget;
              void executeIssueCardCodesPdf(
                { mode: "unissued" },
                "Kartsız aktif öğrenciler",
              );
            }}
            data-testid="issue-unissued-cards-pdf-btn"
            className="farabi-btn-secondary px-3 py-1.5 text-sm"
          >
            {issuingCardCodesPdf ? "Kartlar Basılıyor..." : "Kartsızlara Kart Bas"}
          </button>

          <button
            type="button"
            disabled={
              issuingCardCodesPdf ||
              (selectedIds.size === 0 && !cardPdfGradeSection)
            }
            onClick={(e) => {
              issueActionButtonRef.current = e.currentTarget;
              if (selectedIds.size > 0) {
                void executeIssueCardCodesPdf(
                  { mode: "selected", studentIds: [...selectedIds] },
                  `Seçili ${selectedIds.size} öğrenci`,
                );
              } else if (cardPdfGradeSection) {
                void executeIssueCardCodesPdf(
                  { mode: "class", gradeSection: cardPdfGradeSection },
                  `${cardPdfGradeSection} sınıfı`,
                );
              }
            }}
            data-testid="issue-cards-pdf-btn"
            title="Seçili öğrenciler veya sınıf için kart kodlu A4 PDF bas"
            className="farabi-btn-secondary px-3 py-1.5 text-sm tabular-nums"
          >
            {selectedIds.size > 0
              ? `Seçili Kart Bas (${selectedIds.size})`
              : cardPdfGradeSection
                ? `${cardPdfGradeSection} Kart Bas`
                : "Sınıf / Seçili Kart Bas"}
          </button>

          <button
            ref={bulkDeactivateTriggerRef}
            type="button"
            onClick={() => {
              setBulkDeactivateError(null);
              setBulkDeactivateGradeSection(
                cardPdfGradeSection || gradeSections[0] || "",
              );
              setShowBulkDeactivateModal(true);
            }}
            data-testid="bulk-deactivate-open-btn"
            className="farabi-btn-secondary px-3 py-1.5 text-sm"
          >
            Sınıfı Pasife Al
          </button>

          <button
            type="button"
            onClick={() => {
              setShowImportPanel((prev) => !prev);
              setErrorMessage(null);
              setStatusMessage(null);
            }}
            data-testid="student-import-toggle"
            className="farabi-btn-secondary px-3 py-1.5 text-sm"
          >
            {showImportPanel ? "Excel Panelini Kapat" : "Toplu Excel Aktar"}
          </button>

          <button
            type="button"
            onClick={() => {
              setShowCreateForm((prev) => !prev);
              setErrorMessage(null);
              setStatusMessage(null);
            }}
            data-testid="student-create-toggle"
            className="farabi-btn-primary px-3.5 py-1.5 text-sm"
          >
            {showCreateForm ? "Formu Kapat" : "+ Yeni Öğrenci"}
          </button>
        </div>
      </div>

      {showImportPanel && (
        <StudentBulkImportPanel
          onClose={() => setShowImportPanel(false)}
          onImported={async (message) => {
            setStatusMessage(message);
            setShowImportPanel(false);
            setPage(1);
            await loadStudents();
          }}
        />
      )}

      {errorMessage && (
        <div
          role="alert"
          data-testid="students-error"
          className="rounded border p-3 text-sm"
          style={{
            backgroundColor: "var(--farabi-danger-soft)",
            borderColor: "var(--farabi-danger)",
            color: "var(--farabi-danger-text)",
          }}
        >
          {errorMessage}
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          data-testid="students-status"
          className="rounded border p-3 text-sm"
          style={{
            backgroundColor: "var(--farabi-teal-soft)",
            borderColor: "var(--farabi-teal)",
            color: "var(--farabi-teal-text)",
          }}
        >
          {statusMessage}
        </div>
      )}

      {issuedBanner && (
        <div
          role="status"
          data-testid="card-issued-banner"
          className="rounded border p-3 flex flex-wrap items-center justify-between gap-3 text-sm tabular-nums"
          style={{
            backgroundColor: "var(--farabi-teal-soft)",
            borderColor: "var(--farabi-teal)",
            color: "var(--farabi-teal-text)",
          }}
        >
          <div>
            <strong>Yeni kart üretildi:</strong> {issuedBanner.studentName} (
            {issuedBanner.schoolNumber}) · Maskeli Kart:{" "}
            <code className="font-mono">{issuedBanner.maskedToken}</code> ·
            Tarih: {formatTurkishDate(issuedBanner.issuedAt)}
          </div>
          <div className="flex items-center gap-2 no-print">
            <button
              type="button"
              disabled={downloadingPdf}
              onClick={() =>
                void handleDownloadCardsPdf([issuedBanner.studentId])
              }
              data-testid="banner-download-card-pdf-btn"
              className="farabi-btn-secondary px-3 py-1 text-xs"
            >
              Kart PDF İndir
            </button>
            <button
              type="button"
              onClick={() => setIssuedBanner(null)}
              className="farabi-btn-secondary px-2 py-1 text-xs"
            >
              Kapat
            </button>
          </div>
        </div>
      )}

      {showCreateForm && (
        <form
          onSubmit={handleCreateSubmit}
          aria-label="Yeni Öğrenci Kaydı"
          className="farabi-sheet p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
        >
          <div>
            <label
              htmlFor="new-student-number"
              className="block text-xs font-semibold mb-1"
            >
              Okul No *
            </label>
            <input
              id="new-student-number"
              type="text"
              required
              maxLength={32}
              value={newSchoolNumber}
              onChange={(e) => setNewSchoolNumber(e.target.value)}
              placeholder="Örn. 2026-101"
              data-testid="student-school-number-input"
              className="farabi-input w-full px-3 py-1.5 text-sm font-mono tabular-nums"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-1">
            <label
              htmlFor="new-student-name"
              className="block text-xs font-semibold mb-1"
            >
              Ad Soyad *
            </label>
            <input
              id="new-student-name"
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={newFullName}
              onChange={(e) => setNewFullName(e.target.value)}
              placeholder="Örn. Ayşe Çelik"
              data-testid="student-fullname-input"
              className="farabi-input w-full px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="new-student-grade"
              className="block text-xs font-semibold mb-1"
            >
              Sınıf *
            </label>
            <input
              id="new-student-grade"
              type="text"
              required
              maxLength={16}
              value={newGrade}
              onChange={(e) => setNewGrade(e.target.value)}
              placeholder="Örn. 10"
              data-testid="student-grade-input"
              className="farabi-input w-full px-3 py-1.5 text-sm tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="new-student-section"
              className="block text-xs font-semibold mb-1"
            >
              Şube *
            </label>
            <input
              id="new-student-section"
              type="text"
              required
              maxLength={16}
              value={newSection}
              onChange={(e) => setNewSection(e.target.value)}
              placeholder="Örn. A"
              data-testid="student-section-input"
              className="farabi-input w-full px-3 py-1.5 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={creating}
            data-testid="student-create-submit"
            className="farabi-btn-primary px-4 py-1.5 text-sm"
          >
            {creating ? "Kaydediliyor..." : "Öğrenciyi Kaydet"}
          </button>
        </form>
      )}

      {editingStudent && (
        <form
          onSubmit={handleEditSubmit}
          aria-label="Öğrenci Düzenle"
          data-testid="student-edit-form"
          className="farabi-sheet p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold tabular-nums">
              Düzenle: {editingStudent.fullName} ({editingStudent.schoolNumber})
            </h2>
            <button
              type="button"
              onClick={() => setEditingStudent(null)}
              className="farabi-btn-secondary px-2.5 py-1 text-xs"
            >
              Vazgeç
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label
                htmlFor="edit-student-school-number"
                className="block text-xs font-semibold mb-1"
              >
                Okul No *
              </label>
              <input
                id="edit-student-school-number"
                type="text"
                required
                maxLength={32}
                value={editSchoolNumber}
                onChange={(e) => setEditSchoolNumber(e.target.value)}
                data-testid="edit-student-school-number"
                className="farabi-input w-full px-3 py-1.5 text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="edit-student-fullname"
                className="block text-xs font-semibold mb-1"
              >
                Ad Soyad *
              </label>
              <input
                id="edit-student-fullname"
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={editFullName}
                onChange={(e) => setEditFullName(e.target.value)}
                data-testid="edit-student-fullname"
                className="farabi-input w-full px-3 py-1.5 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="edit-student-grade"
                className="block text-xs font-semibold mb-1"
              >
                Sınıf *
              </label>
              <input
                id="edit-student-grade"
                type="text"
                required
                maxLength={16}
                value={editGrade}
                onChange={(e) => setEditGrade(e.target.value)}
                data-testid="edit-student-grade"
                className="farabi-input w-full px-3 py-1.5 text-sm tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="edit-student-section"
                className="block text-xs font-semibold mb-1"
              >
                Şube *
              </label>
              <input
                id="edit-student-section"
                type="text"
                required
                maxLength={16}
                value={editSection}
                onChange={(e) => setEditSection(e.target.value)}
                data-testid="edit-student-section"
                className="farabi-input w-full px-3 py-1.5 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={editIsActive}
                onChange={(e) => setEditIsActive(e.target.checked)}
                data-testid="edit-student-active-checkbox"
              />
              <span>Öğrenci kaydı aktif</span>
            </label>

            <button
              type="submit"
              disabled={savingEdit}
              data-testid="edit-student-save-btn"
              className="farabi-btn-primary px-4 py-1.5 text-sm"
            >
              {savingEdit ? "Kaydediliyor..." : "Değişiklikleri Kaydet"}
            </button>
          </div>
        </form>
      )}

      <form
        onSubmit={handleSearchSubmit}
        className="flex flex-wrap items-end gap-2 no-print"
      >
        <div className="flex-1 min-w-48">
          <label
            htmlFor="students-search-input"
            className="block text-xs font-semibold mb-1"
          >
            Öğrenci Ara
          </label>
          <input
            id="students-search-input"
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Ad soyad veya okul numarası..."
            data-testid="students-search"
            className="farabi-input w-full px-3 py-1.5 text-sm"
          />
        </div>

        <div className="w-24">
          <label
            htmlFor="students-grade-filter"
            className="block text-xs font-semibold mb-1"
          >
            Sınıf
          </label>
          <input
            id="students-grade-filter"
            type="text"
            value={gradeFilter}
            onChange={(e) => {
              setPage(1);
              setGradeFilter(e.target.value);
            }}
            placeholder="Tümü"
            data-testid="students-grade-filter"
            className="farabi-input w-full px-2.5 py-1.5 text-sm tabular-nums"
          />
        </div>

        <div className="w-24">
          <label
            htmlFor="students-section-filter"
            className="block text-xs font-semibold mb-1"
          >
            Şube
          </label>
          <input
            id="students-section-filter"
            type="text"
            value={sectionFilter}
            onChange={(e) => {
              setPage(1);
              setSectionFilter(e.target.value);
            }}
            placeholder="Tümü"
            data-testid="students-section-filter"
            className="farabi-input w-full px-2.5 py-1.5 text-sm"
          />
        </div>

        <div>
          <label
            htmlFor="students-active-filter"
            className="block text-xs font-semibold mb-1"
          >
            Durum
          </label>
          <select
            id="students-active-filter"
            value={activeFilter}
            onChange={(e) => {
              setPage(1);
              setActiveFilter(e.target.value as ActiveFilter);
            }}
            data-testid="students-active-filter"
            className="farabi-input px-2.5 py-1.5 text-sm"
          >
            <option value="all">Tümü</option>
            <option value="true">Aktif</option>
            <option value="false">Pasif</option>
          </select>
        </div>

        <button
          type="submit"
          className="farabi-btn-secondary px-3.5 py-1.5 text-sm"
        >
          Ara
        </button>
      </form>

      <div className="farabi-sheet overflow-x-auto">
        <table
          data-testid="students-table"
          className="w-full text-left text-sm border-collapse"
        >
          <thead>
            <tr
              className="border-b text-xs uppercase tracking-wider"
              style={{
                backgroundColor: "var(--farabi-surface-subtle)",
                borderColor: "var(--farabi-border)",
                color: "var(--farabi-text-muted)",
              }}
            >
              <th className="px-2 py-2.5 w-8 no-print">
                <input
                  type="checkbox"
                  aria-label="Tüm öğrencileri seç"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAllVisible}
                />
              </th>
              <th className="px-3 py-2.5 font-bold">Okul No</th>
              <th className="px-3 py-2.5 font-bold">Ad Soyad</th>
              <th className="px-3 py-2.5 font-bold">Sınıf / Şube</th>
              <th className="px-3 py-2.5 font-bold">Aktif Ödünç</th>
              <th className="px-3 py-2.5 font-bold">Kart Durumu</th>
              <th className="px-3 py-2.5 font-bold text-right no-print">
                İşlemler
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-3 py-5 text-center text-sm"
                  style={{ color: "var(--farabi-text-muted)" }}
                >
                  Öğrenciler yükleniyor...
                </td>
              </tr>
            ) : students.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-3 py-5 text-center text-sm"
                  style={{ color: "var(--farabi-text-muted)" }}
                >
                  Kriterlere uygun öğrenci kaydı bulunamadı.
                </td>
              </tr>
            ) : (
              students.map((student) => {
                const isBusy = busyStudentId === student.id;
                const hasActiveCard = student.activeCard !== null;
                return (
                  <tr
                    key={student.id}
                    className="border-t"
                    style={{ borderColor: "var(--farabi-border)" }}
                  >
                    <td className="px-2 py-2.5 no-print">
                      <input
                        type="checkbox"
                        aria-label={`${student.fullName} seç`}
                        checked={selectedIds.has(student.id)}
                        onChange={() => toggleSelectStudent(student.id)}
                      />
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs tabular-nums whitespace-nowrap">
                      {student.schoolNumber}
                    </td>
                    <td className="px-3 py-2.5 font-semibold whitespace-nowrap">
                      {student.fullName}
                      {!student.isActive && (
                        <span
                          className="ml-2 rounded px-1.5 py-0.5 text-[11px] font-semibold"
                          style={{
                            backgroundColor: "var(--farabi-gold-soft)",
                            color: "var(--farabi-gold-text)",
                          }}
                        >
                          Pasif
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">
                      {student.grade}-{student.section}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">
                      {student.activeLoanCount}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1">
                        <span
                          className="rounded px-2 py-0.5 text-xs font-bold whitespace-nowrap tabular-nums"
                          style={
                            hasActiveCard
                              ? {
                                  backgroundColor: "var(--farabi-teal-soft)",
                                  color: "var(--farabi-teal-text)",
                                }
                              : {
                                  backgroundColor: "var(--farabi-gold-soft)",
                                  color: "var(--farabi-gold-text)",
                                }
                          }
                        >
                          {hasActiveCard
                            ? `Aktif Kart (${student.activeCard!.maskedToken})`
                            : "Kart Yok / İptal"}
                        </span>
                        {student.hasCardCode && (
                          <span
                            data-testid="student-card-code-badge"
                            className="rounded px-2 py-0.5 text-[11px] font-semibold font-mono whitespace-nowrap tabular-nums"
                            style={{
                              backgroundColor: "var(--farabi-primary-soft)",
                              color: "var(--farabi-primary-text)",
                            }}
                          >
                            Kart Kodu: {student.cardBarcode ?? "Tanımlı"}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap no-print">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy || !student.isActive}
                          onClick={() => void handleIssueCard(student)}
                          data-testid="issue-card-btn"
                          className="farabi-btn-secondary px-2.5 py-1 text-xs whitespace-nowrap"
                        >
                          Kart Üret / Yenile
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          data-testid="student-row-actions-btn"
                          aria-haspopup="menu"
                          aria-expanded={openMenu?.student.id === student.id}
                          aria-label="Öğrenci işlemleri"
                          title="İşlemler"
                          onClick={(e) => {
                            if (openMenu?.student.id === student.id) {
                              setOpenMenu(null);
                              return;
                            }
                            menuButtonRef.current = e.currentTarget;
                            const rect =
                              e.currentTarget.getBoundingClientRect();
                            const estimatedMenuHeight = 140;
                            const menuWidth = 192; // w-48
                            const openUp =
                              window.innerHeight - rect.bottom <
                                estimatedMenuHeight &&
                              rect.top > estimatedMenuHeight;
                            const maxRight = Math.max(
                              8,
                              window.innerWidth - menuWidth - 8,
                            );
                            const clampedRight = Math.min(
                              Math.max(8, window.innerWidth - rect.right),
                              maxRight,
                            );
                            setOpenMenu({
                              student,
                              top: openUp
                                ? Math.max(8, rect.top - 6)
                                : Math.min(
                                    window.innerHeight - estimatedMenuHeight,
                                    rect.bottom + 6,
                                  ),
                              right: clampedRight,
                              openUp,
                            });
                          }}
                          className="farabi-btn-secondary inline-flex items-center justify-center px-2 py-1 text-xs"
                          style={
                            openMenu?.student.id === student.id
                              ? {
                                  backgroundColor: "var(--farabi-primary-soft)",
                                  borderColor: "var(--farabi-primary)",
                                  color: "var(--farabi-primary-text)",
                                }
                              : undefined
                          }
                        >
                          <MoreHorizontalIcon width={16} height={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {openMenu && (
        <div
          ref={menuPopoverRef}
          role="menu"
          aria-label={`${openMenu.student.fullName} işlemleri`}
          data-testid="student-row-actions-menu"
          className="fixed z-50 w-48 rounded-md border py-1"
          style={{
            top: openMenu.openUp ? undefined : `${openMenu.top}px`,
            bottom: openMenu.openUp
              ? `${window.innerHeight - openMenu.top}px`
              : undefined,
            right: `${openMenu.right}px`,
            backgroundColor: "var(--farabi-surface)",
            borderColor: "var(--farabi-border-control)",
            color: "var(--farabi-text)",
          }}
        >
          {openMenu.student.isActive && (
            <button
              type="button"
              role="menuitem"
              data-testid="reprint-card-code-btn"
              onClick={() => {
                const target = openMenu.student;
                setOpenMenu(null);
                void executeIssueCardCodesPdf(
                  { mode: "selected", studentIds: [target.id] },
                  `${target.fullName} (${target.schoolNumber})`,
                  true,
                );
              }}
              className="w-full text-left px-3 py-2 text-xs font-semibold cursor-pointer"
              style={{
                color: "var(--farabi-primary-text)",
                backgroundColor: "transparent",
              }}
            >
              Kartı Yenile &amp; Bas
            </button>
          )}
          {openMenu.student.activeCard !== null && (
            <button
              type="button"
              role="menuitem"
              data-testid="revoke-card-btn"
              onClick={() => {
                const target = openMenu.student;
                setOpenMenu(null);
                void handleRevokeCard(target);
              }}
              className="w-full text-left px-3 py-2 text-xs font-semibold cursor-pointer"
              style={{
                color: "var(--farabi-danger-text)",
                backgroundColor: "transparent",
              }}
            >
              Kartı İptal Et
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            data-testid="edit-student-btn"
            onClick={() => {
              const target = openMenu.student;
              setOpenMenu(null);
              openEditPanel(target);
            }}
            className="w-full text-left px-3 py-2 text-xs font-semibold cursor-pointer"
            style={{
              color: "var(--farabi-text)",
              backgroundColor: "transparent",
            }}
          >
            Düzenle / Pasife Al
          </button>
          {openMenu.student.isActive && (
            <button
              type="button"
              role="menuitem"
              data-testid="reset-password-btn"
              onClick={() => {
                const target = openMenu.student;
                setOpenMenu(null);
                openResetModal(target);
              }}
              className="w-full text-left px-3 py-2 text-xs font-semibold cursor-pointer"
              style={{
                color: "var(--farabi-text)",
                backgroundColor: "transparent",
              }}
            >
              Parola Sıfırla
            </button>
          )}
        </div>
      )}

      <PaginationControls
        page={page}
        totalPages={totalPages}
        onPageChange={setPage}
        disabled={loading}
        summary={`Toplam ${total} öğrenci`}
        ariaLabel="Öğrenciler sayfalama"
      />

      {resetTarget && (
        <ModalDialog
          labelledBy="reset-password-modal-title"
          onClose={closeResetModal}
          busy={resetSubmitting}
          returnFocusRef={menuButtonRef}
          testId="reset-password-modal"
        >
          <div className="flex items-start justify-between gap-3">
            <h2
              id="reset-password-modal-title"
              className="text-base font-bold"
            >
              {resetResult
                ? "Geçici Öğrenci Giriş Bilgileri"
                : "Öğrenci Parolasını Sıfırla"}
            </h2>
            <button
              type="button"
              onClick={closeResetModal}
              disabled={resetSubmitting}
              data-testid="reset-password-modal-close"
              className="farabi-btn-secondary px-2 py-0.5 text-xs no-print"
            >
              Kapat
            </button>
          </div>

          {resetError && (
            <div
              role="alert"
              className="rounded border p-2.5 text-sm"
              style={{
                backgroundColor: "var(--farabi-danger-soft)",
                borderColor: "var(--farabi-danger)",
                color: "var(--farabi-danger-text)",
              }}
            >
              {resetError}
            </div>
          )}

          {!resetResult ? (
            <div className="space-y-4">
              <p
                className="text-sm"
                style={{ color: "var(--farabi-text-muted)" }}
              >
                <strong style={{ color: "var(--farabi-text)" }}>
                  {resetTarget.fullName} ({resetTarget.schoolNumber})
                </strong>{" "}
                adlı öğrencinin önceki parolası ve açık oturumları iptal
                edilecektir. Öğrencinin henüz giriş hesabı yoksa yeni bir
                öğrenci hesabı otomatik olarak oluşturulacaktır.
              </p>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={closeResetModal}
                  disabled={resetSubmitting}
                  className="farabi-btn-secondary px-3 py-1.5 text-sm"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmResetPassword()}
                  disabled={resetSubmitting}
                  data-testid="confirm-reset-password-btn"
                  className="farabi-btn-primary px-3.5 py-1.5 text-sm font-bold"
                >
                  {resetSubmitting ? "Sıfırlanıyor..." : "Onayla ve Sıfırla"}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div
                className="rounded border p-2.5 text-xs font-medium"
                style={{
                  backgroundColor: "var(--farabi-gold-soft)",
                  borderColor: "var(--farabi-gold)",
                  color: "var(--farabi-gold-text)",
                }}
              >
                Bu geçici parola yalnızca bir kez gösterilir. Pencere
                kapatıldığında tekrar görüntülenemez.
              </div>

              {resetResult.createdAccount && (
                <p
                  className="text-xs font-semibold"
                  style={{ color: "var(--farabi-teal-text)" }}
                >
                  Yeni öğrenci giriş hesabı oluşturuldu ve etkinleştirildi.
                </p>
              )}

              <OneTimeCredentials
                schoolCode={resetResult.schoolCode}
                username={resetResult.username}
                temporaryPassword={resetResult.temporaryPassword}
                onClose={closeResetModal}
              />
            </div>
          )}
        </ModalDialog>
      )}

      {reprintConfirm && (
        <ModalDialog
          labelledBy="reprint-card-code-modal-title"
          onClose={closeReprintModal}
          busy={issuingCardCodesPdf}
          returnFocusRef={
            reprintConfirm.returnToMenu ? menuButtonRef : issueActionButtonRef
          }
          testId="reprint-confirm-modal"
        >
          <div className="flex items-start justify-between gap-3">
            <h2
              id="reprint-card-code-modal-title"
              className="text-base font-bold"
            >
              Kart Kodunu Yenile ve Yeniden Bas
            </h2>
            <button
              type="button"
              onClick={closeReprintModal}
              disabled={issuingCardCodesPdf}
              data-testid="reprint-confirm-modal-close"
              className="farabi-btn-secondary px-2 py-0.5 text-xs no-print"
            >
              Kapat
            </button>
          </div>

          {reprintError && (
            <div
              role="alert"
              className="rounded border p-2.5 text-sm"
              style={{
                backgroundColor: "var(--farabi-danger-soft)",
                borderColor: "var(--farabi-danger)",
                color: "var(--farabi-danger-text)",
              }}
            >
              {reprintError}
            </div>
          )}

          <div className="space-y-4">
            <div
              className="rounded border p-3 text-sm"
              style={{
                backgroundColor: "var(--farabi-gold-soft)",
                borderColor: "var(--farabi-gold)",
                color: "var(--farabi-gold-text)",
              }}
            >
              <strong>Uyarı:</strong>{" "}
              <span className="tabular-nums">
                {reprintConfirm.alreadyIssuedCount}
              </span>{" "}
              öğrencinin mevcut 6 haneli kart kodu zaten tanımlı. Yeniden basım
              onaylandığında önceki 6 haneli kart kodları{" "}
              <strong>anında geçersiz olacak</strong> ve yeni kart kodları içeren
              A4 PDF dosyası indirilecektir.
            </div>

            <p
              className="text-sm tabular-nums"
              style={{ color: "var(--farabi-text-muted)" }}
            >
              Kapsam:{" "}
              <strong style={{ color: "var(--farabi-text)" }}>
                {reprintConfirm.label}
              </strong>{" "}
              (toplam {reprintConfirm.totalCount} kart).
            </p>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={closeReprintModal}
                disabled={issuingCardCodesPdf}
                className="farabi-btn-secondary px-3 py-1.5 text-sm"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={() =>
                  void executeIssueCardCodesPdf(
                    reprintConfirm.payload,
                    reprintConfirm.label,
                    reprintConfirm.returnToMenu,
                  )
                }
                disabled={issuingCardCodesPdf}
                data-testid="confirm-reprint-card-code-btn"
                className="farabi-btn-primary px-3.5 py-1.5 text-sm font-bold"
              >
                {issuingCardCodesPdf
                  ? "Kartlar Basılıyor..."
                  : "Onayla ve Yeniden Bas"}
              </button>
            </div>
          </div>
        </ModalDialog>
      )}

      {showBulkDeactivateModal && (
        <ModalDialog
          labelledBy="bulk-deactivate-modal-title"
          onClose={closeBulkDeactivateModal}
          busy={bulkDeactivating}
          returnFocusRef={bulkDeactivateTriggerRef}
          testId="bulk-deactivate-modal"
        >
          <div className="flex items-start justify-between gap-3">
            <h2
              id="bulk-deactivate-modal-title"
              className="text-base font-bold"
            >
              Sınıf / Şube Toplu Pasife Alma
            </h2>
            <button
              type="button"
              onClick={closeBulkDeactivateModal}
              disabled={bulkDeactivating}
              data-testid="bulk-deactivate-modal-close"
              className="farabi-btn-secondary px-2 py-0.5 text-xs no-print"
            >
              Kapat
            </button>
          </div>

          {bulkDeactivateError && (
            <div
              role="alert"
              data-testid="bulk-deactivate-error"
              className="rounded border p-2.5 text-sm"
              style={{
                backgroundColor: "var(--farabi-danger-soft)",
                borderColor: "var(--farabi-danger)",
                color: "var(--farabi-danger-text)",
              }}
            >
              {bulkDeactivateError}
            </div>
          )}

          <form
            onSubmit={handleBulkDeactivateSubmit}
            className="space-y-4"
            aria-label="Sınıf / Şube Toplu Pasife Alma Formu"
          >
            <p className="text-sm" style={{ color: "var(--farabi-text-muted)" }}>
              Seçilen sınıftaki aktif öğrenciler tek işlemde pasife alınır; mevcut
              kart kodları ve oturumlar kapatılır. Ödünç geçmişi korunur; üzerinde
              iade edilmemiş kitabı olan öğrenci varsa işlem iptal edilir.
            </p>

            <div className="flex flex-wrap gap-3 text-sm">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="bulk-deactivate-scope"
                  value="gradeSection"
                  checked={bulkDeactivateScope === "gradeSection"}
                  onChange={() => setBulkDeactivateScope("gradeSection")}
                />
                <span>Sınıf / Şube</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="bulk-deactivate-scope"
                  value="grade"
                  checked={bulkDeactivateScope === "grade"}
                  onChange={() => setBulkDeactivateScope("grade")}
                />
                <span>Tüm Sınıf Düzeyi (örn. 12)</span>
              </label>
            </div>

            {bulkDeactivateScope === "gradeSection" ? (
              <div>
                <label
                  htmlFor="bulk-deactivate-class-select"
                  className="block text-xs font-semibold mb-1"
                >
                  Pasife Alınacak Sınıf / Şube *
                </label>
                <select
                  id="bulk-deactivate-class-select"
                  data-testid="bulk-deactivate-class-select"
                  value={bulkDeactivateGradeSection}
                  onChange={(e) => setBulkDeactivateGradeSection(e.target.value)}
                  className="farabi-input w-full px-3 py-1.5 text-sm"
                  required
                >
                  <option value="">Sınıf / Şube seçin...</option>
                  {gradeSections.map((gs) => (
                    <option key={gs} value={gs}>
                      {gs}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="bulk-deactivate-grade-input"
                  className="block text-xs font-semibold mb-1"
                >
                  Pasife Alınacak Sınıf Düzeyi *
                </label>
                <input
                  id="bulk-deactivate-grade-input"
                  type="text"
                  maxLength={16}
                  required
                  placeholder="Örn. 12"
                  value={bulkDeactivateGrade}
                  onChange={(e) => setBulkDeactivateGrade(e.target.value)}
                  data-testid="bulk-deactivate-grade-input"
                  className="farabi-input w-full px-3 py-1.5 text-sm tabular-nums"
                />
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={closeBulkDeactivateModal}
                disabled={bulkDeactivating}
                className="farabi-btn-secondary px-3 py-1.5 text-sm"
              >
                Vazgeç
              </button>
              <button
                type="submit"
                disabled={bulkDeactivating}
                data-testid="confirm-bulk-deactivate-btn"
                className="farabi-btn-primary px-3.5 py-1.5 text-sm font-bold"
              >
                {bulkDeactivating ? "Pasife Alınıyor..." : "Sınıfı Pasife Al"}
              </button>
            </div>
          </form>
        </ModalDialog>
      )}
    </section>
  );
}
