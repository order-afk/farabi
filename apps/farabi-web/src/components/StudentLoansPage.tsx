import { useCallback, useEffect, useRef, useState } from "react";
import {
  RESERVATION_STATUS_LABELS_TR,
  type LoanDetailDto,
  type PaginatedMeta,
  type ReservationDto,
} from "@farabi/shared";
import { formatApiError } from "../lib/api-client";
import { listLoans, listReservations } from "../lib/circulation-client";
import { materialCoverUrl } from "../lib/cover-url";
import {
  formatDateTimeTr,
  formatDateTr,
  getDueDateStatus,
} from "../lib/date-format";
import { isAbortError } from "../lib/pagination";
import { BookCover } from "./BookCover";
import { PaginationControls } from "./PaginationControls";

const DEFAULT_LIMIT = 25;

export default function StudentLoansPage({ schoolName }: { schoolName: string }) {
  const [loansPage, setLoansPage] = useState(1);
  const [loansMeta, setLoansMeta] = useState<PaginatedMeta>({
    page: 1,
    limit: DEFAULT_LIMIT,
    total: 0,
    totalPages: 0,
  });
  const [loans, setLoans] = useState<LoanDetailDto[]>([]);
  const [reservations, setReservations] = useState<ReservationDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const latestLoadRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const loadData = useCallback(async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const loadId = ++latestLoadRef.current;
    const isLatest = () =>
      loadId === latestLoadRef.current && !controller.signal.aborted;

    setLoading(true);
    setErrorMessage(null);
    try {
      const [loansRes, lostLoansRes, reservationsRes] = await Promise.all([
        listLoans(
          { page: loansPage, limit: DEFAULT_LIMIT, status: "active" },
          { signal: controller.signal },
        ),
        loansPage === 1
          ? listLoans(
              { page: 1, limit: DEFAULT_LIMIT, status: "lost" },
              { signal: controller.signal },
            )
          : Promise.resolve({ items: [] as LoanDetailDto[] }),
        listReservations(
          { page: 1, limit: DEFAULT_LIMIT },
          { signal: controller.signal },
        ),
      ]);
      if (!isLatest()) return;
      const mergedLoans =
        loansPage === 1
          ? [
              ...loansRes.items,
              ...lostLoansRes.items.filter(
                (lost) => !loansRes.items.some((active) => active.id === lost.id),
              ),
            ]
          : loansRes.items;
      setLoans(mergedLoans);
      setLoansMeta(loansRes.meta);
      setReservations(reservationsRes.items);
      if (loansPage > 1 && loansPage > loansRes.meta.totalPages) {
        setLoansPage(Math.max(1, loansRes.meta.totalPages));
      }
    } catch (err) {
      if (!isLatest() || isAbortError(err)) return;
      setErrorMessage(
        formatApiError(err, "Ödünç ve rezervasyon bilgileri yüklenemedi."),
      );
    } finally {
      if (isLatest()) {
        setLoading(false);
      }
    }
  }, [loansPage]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const activeReservations = reservations.filter(
    (r) => r.status === "waiting" || r.status === "ready",
  );

  if (loading) {
    return (
      <p className="text-sm py-4" style={{ color: "var(--farabi-text-muted)" }}>
        Ödünç ve rezervasyon bilgileriniz yükleniyor...
      </p>
    );
  }

  return (
    <section
      aria-label="Ödünç & Rezervasyonlarım"
      data-testid="student-loans-page"
      className="space-y-6 min-w-0"
    >
      <div
        className="border-b pb-3"
        style={{ borderColor: "var(--farabi-border)" }}
      >
        <h1 className="text-xl font-bold font-editorial tracking-tight">
          Ödünç &amp; Rezervasyonlarım
        </h1>
        <p
          className="text-xs sm:text-sm mt-0.5"
          style={{ color: "var(--farabi-text-muted)" }}
        >
          Üzerinizdeki aktif ödünç kitapların teslim tarihlerini ve mevcut
          rezervasyon durumunuzu görüntüleyin. İşlemler için kütüphane görevlisi
          ile iletişime geçebilirsiniz.
        </p>
      </div>

      {errorMessage && (
        <div
          role="alert"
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

      {/* Active Loans (read-only) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold">Aktif Ödünç Kitaplarım</h2>
          <span
            className="text-xs font-semibold tabular-nums"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            {loansMeta.total} kayıt
          </span>
        </div>

        {loans.length === 0 ? (
          <div
            data-testid="student-loans-empty"
            className="farabi-sheet p-5 text-center space-y-2"
          >
            <p
              className="text-sm font-semibold"
              style={{ color: "var(--farabi-text)" }}
            >
              Üzerinizde aktif ödünç kitap yok.
            </p>
            <p
              className="text-xs max-w-sm mx-auto"
              style={{ color: "var(--farabi-text-muted)" }}
            >
              Kütüphaneden ödünç aldığınız kitaplar ve son teslim tarihleri
              burada görünür.
            </p>
          </div>
        ) : (
          <ul data-testid="student-loans-list" className="space-y-3">
            {loans.map((loan) => {
              const dueStatus = getDueDateStatus(
                loan.dueAt,
                loan.isOverdue,
                loan.overdueDays,
              );
              const badgeLabel =
                loan.status === "lost"
                  ? "Kayıp"
                  : dueStatus.kind === "overdue"
                    ? `Gecikmiş (${loan.overdueDays} gün)`
                    : dueStatus.kind === "due-soon"
                      ? dueStatus.label
                      : "Aktif";

              const statusStyle =
                loan.status === "lost" || dueStatus.kind === "overdue"
                  ? {
                      backgroundColor: "var(--farabi-danger-soft)",
                      color: "var(--farabi-danger-text)",
                      border: "1px solid var(--farabi-danger)",
                    }
                  : dueStatus.kind === "due-soon"
                    ? {
                        backgroundColor: "var(--farabi-gold-soft)",
                        color: "var(--farabi-gold-text)",
                        border: "1px solid var(--farabi-gold)",
                      }
                    : {
                        backgroundColor: "var(--farabi-teal-soft)",
                        color: "var(--farabi-teal-text)",
                        border: "1px solid var(--farabi-teal)",
                      };

              return (
                <li
                  key={loan.id}
                  data-testid={`student-loan-item-${loan.id}`}
                  className="farabi-sheet p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <BookCover
                      materialId={loan.schoolMaterialId}
                      title={loan.materialTitle}
                      author={loan.materialAuthor}
                      schoolName={schoolName}
                      coverUrl={materialCoverUrl(loan.schoolMaterialId, loan)}
                      size="sm"
                    />
                    <div className="min-w-0 break-words">
                      <p
                        className="font-editorial font-bold text-[15px] leading-snug"
                        style={{ color: "var(--farabi-text)" }}
                      >
                        {loan.materialTitle}
                      </p>
                      <p
                        className="text-xs mt-0.5"
                        style={{ color: "var(--farabi-text-muted)" }}
                      >
                        {loan.materialAuthor ?? "Yazar belirtilmemiş"}
                      </p>
                      <p
                        className="text-xs mt-1 tabular-nums"
                        style={{ color: "var(--farabi-text-muted)" }}
                      >
                        Demirbaş:{" "}
                        <span className="font-mono font-semibold" style={{ color: "var(--farabi-text)" }}>
                          {loan.assetNumber}
                        </span>{" "}
                        · Alım: {formatDateTr(loan.loanedAt)} · Son teslim:{" "}
                        <strong style={{ color: "var(--farabi-text)" }}>
                          {formatDateTr(loan.dueAt)}
                        </strong>
                      </p>
                    </div>
                  </div>
                  <span
                    data-testid="student-loan-status-badge"
                    className="self-start sm:self-center shrink-0 rounded px-2.5 py-1 text-xs font-semibold whitespace-nowrap"
                    style={statusStyle}
                  >
                    {badgeLabel}
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        {loansMeta.totalPages > 1 && (
          <PaginationControls
            page={loansMeta.page}
            totalPages={loansMeta.totalPages}
            onPageChange={setLoansPage}
            disabled={loading}
            testId="student-loans-pagination"
          />
        )}
      </div>

      {/* Active Reservations (read-only) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold">Rezervasyon Durumum</h2>
          <span
            className="text-xs font-semibold tabular-nums"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            {activeReservations.length} kayıt
          </span>
        </div>

        {activeReservations.length === 0 ? (
          <div
            data-testid="student-reservations-empty"
            className="farabi-sheet p-5 text-center space-y-2"
          >
            <p
              className="text-sm font-semibold"
              style={{ color: "var(--farabi-text)" }}
            >
              Aktif rezervasyonunuz bulunmuyor.
            </p>
            <p
              className="text-xs max-w-sm mx-auto"
              style={{ color: "var(--farabi-text-muted)" }}
            >
              Kütüphane görevlisi sizin adınıza bir kitap rezerve ettiğinde
              sıra durumunuz burada görünür.
            </p>
          </div>
        ) : (
          <ul data-testid="student-reservations-list" className="space-y-3">
            {activeReservations.map((res) => (
              <li
                key={res.id}
                data-testid={`student-reservation-item-${res.id}`}
                className="farabi-sheet p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <BookCover
                    materialId={res.schoolMaterialId}
                    title={res.materialTitle}
                    author={res.materialAuthor}
                    schoolName={schoolName}
                    size="sm"
                  />
                  <div className="min-w-0 break-words">
                    <p
                      className="font-editorial font-bold text-[15px] leading-snug"
                      style={{ color: "var(--farabi-text)" }}
                    >
                      {res.materialTitle}
                    </p>
                    <p
                      className="text-xs mt-0.5"
                      style={{ color: "var(--farabi-text-muted)" }}
                    >
                      {res.materialAuthor ?? "Yazar belirtilmemiş"}
                    </p>
                    <p
                      className="text-xs mt-1 tabular-nums"
                      style={{ color: "var(--farabi-text-muted)" }}
                    >
                      Sıra #{res.queuePosition}
                      {res.status === "ready" && res.expiresAt
                        ? ` · Son alma: ${formatDateTimeTr(res.expiresAt)}`
                        : ""}
                    </p>
                  </div>
                </div>
                <span
                  data-testid="student-reservation-status-badge"
                  className="self-start sm:self-center shrink-0 rounded px-2.5 py-1 text-xs font-semibold whitespace-nowrap"
                  style={
                    res.status === "ready"
                      ? {
                          backgroundColor: "var(--farabi-teal-soft)",
                          color: "var(--farabi-teal-text)",
                          border: "1px solid var(--farabi-teal)",
                        }
                      : {
                          backgroundColor: "var(--farabi-gold-soft)",
                          color: "var(--farabi-gold-text)",
                          border: "1px solid var(--farabi-gold)",
                        }
                  }
                >
                  {RESERVATION_STATUS_LABELS_TR[res.status]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
