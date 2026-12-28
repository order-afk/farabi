import { useCallback, useEffect, useRef, useState } from "react";
import type { LoanDetailDto, PaginatedMeta } from "@farabi/shared";
import { formatApiError } from "../lib/api-client";
import { listLoans } from "../lib/circulation-client";
import { materialCoverUrl } from "../lib/cover-url";
import { formatDateTr } from "../lib/date-format";
import { isAbortError } from "../lib/pagination";
import { BookCover } from "./BookCover";
import { PaginationControls } from "./PaginationControls";

const DEFAULT_LIMIT = 25;

export default function StudentReadBooksPage({ schoolName }: { schoolName: string }) {
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState<PaginatedMeta>({
    page: 1,
    limit: DEFAULT_LIMIT,
    total: 0,
    totalPages: 0,
  });
  const [items, setItems] = useState<LoanDetailDto[]>([]);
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
      const res = await listLoans(
        { page, limit: DEFAULT_LIMIT, status: "returned" },
        { signal: controller.signal },
      );
      if (!isLatest()) return;
      setItems(res.items);
      setMeta(res.meta);
      if (page > 1 && page > res.meta.totalPages) {
        setPage(Math.max(1, res.meta.totalPages));
      }
    } catch (err) {
      if (!isLatest() || isAbortError(err)) return;
      setErrorMessage(
        formatApiError(err, "Okuduğunuz kitaplar yüklenemedi."),
      );
    } finally {
      if (isLatest()) {
        setLoading(false);
      }
    }
  }, [page]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  if (loading) {
    return (
      <p className="text-sm py-4" style={{ color: "var(--farabi-text-muted)" }}>
        Okuduğunuz kitaplar yükleniyor...
      </p>
    );
  }

  return (
    <section
      aria-label="Okuduklarım"
      data-testid="student-read-books-page"
      className="space-y-5 min-w-0"
    >
      <div
        className="border-b pb-3 flex flex-wrap items-baseline justify-between gap-2"
        style={{ borderColor: "var(--farabi-border)" }}
      >
        <div>
          <h1 className="text-xl font-bold font-editorial tracking-tight">
            Okuduklarım
          </h1>
          <p
            className="text-xs sm:text-sm mt-0.5"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            Okul kütüphanesinden ödünç alıp iade ettiğiniz kitapların salt
            okunur geçmişi.
          </p>
        </div>
        <span
          className="text-xs font-semibold tabular-nums"
          style={{ color: "var(--farabi-text-muted)" }}
        >
          {meta.total} kitap
        </span>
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

      {items.length === 0 ? (
        <div
          data-testid="student-read-books-empty"
          className="farabi-sheet p-6 text-center space-y-2"
        >
          <p
            className="text-sm font-semibold"
            style={{ color: "var(--farabi-text)" }}
          >
            Henüz iade edilmiş okul kütüphanesi kitabınız yok.
          </p>
          <p
            className="text-xs max-w-md mx-auto"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            Kütüphaneden ödünç aldığınız kitapları teslim ettiğinizde okuma
            geçmişiniz burada listelenir.
          </p>
        </div>
      ) : (
        <>
          <ul
            data-testid="student-read-books-list"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
          >
            {items.map((loan) => (
              <li
                key={loan.id}
                data-testid="student-read-book-item"
                className="farabi-sheet p-3.5 flex gap-3 min-w-0"
              >
                <BookCover
                  materialId={loan.schoolMaterialId}
                  title={loan.materialTitle}
                  author={loan.materialAuthor}
                  schoolName={schoolName}
                  coverUrl={materialCoverUrl(loan.schoolMaterialId, loan)}
                  size="sm"
                />
                <div className="min-w-0 flex-1 space-y-1 break-words">
                  <p
                    className="font-editorial font-bold text-[15px] leading-snug"
                    style={{ color: "var(--farabi-text)" }}
                  >
                    {loan.materialTitle}
                  </p>
                  <p
                    className="text-xs truncate"
                    style={{ color: "var(--farabi-text-muted)" }}
                  >
                    {loan.materialAuthor ?? "Yazar belirtilmemiş"}
                  </p>
                  <div
                    className="pt-1 text-xs tabular-nums space-y-0.5"
                    style={{ color: "var(--farabi-text-muted)" }}
                  >
                    <p>Alım: {formatDateTr(loan.loanedAt)}</p>
                    {loan.returnedAt && (
                      <p>İade: {formatDateTr(loan.returnedAt)}</p>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>

          {meta.totalPages > 1 && (
            <PaginationControls
              page={meta.page}
              totalPages={meta.totalPages}
              onPageChange={setPage}
              disabled={loading}
              testId="student-read-books-pagination"
            />
          )}
        </>
      )}
    </section>
  );
}
