import { useEffect, useState } from "react";
import type { DiscoverBookItemDto } from "@farabi/shared";
import { formatApiError } from "../lib/api-client";
import { materialCoverUrl } from "../lib/cover-url";
import { fetchReadingDiscover } from "../lib/reading-api";
import { BookCover } from "./BookCover";

export default function StudentPopularBooksPage({ schoolName }: { schoolName: string }) {
  const [books, setBooks] = useState<DiscoverBookItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMessage(null);
    fetchReadingDiscover()
      .then((res) => {
        if (active) {
          setBooks(res.popularInSchool);
        }
      })
      .catch((err) => {
        if (active) {
          setErrorMessage(
            formatApiError(err, "Okulda popüler kitaplar yüklenemedi."),
          );
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <p className="text-sm py-4" style={{ color: "var(--farabi-text-muted)" }}>
        Okulda popüler kitaplar yükleniyor...
      </p>
    );
  }

  return (
    <section
      aria-label="Okulda Popüler Kitaplar"
      data-testid="student-popular-books-page"
      className="space-y-5 min-w-0"
    >
      <div
        className="border-b pb-3 flex flex-wrap items-baseline justify-between gap-2"
        style={{ borderColor: "var(--farabi-border)" }}
      >
        <div>
          <h1 className="text-xl font-bold font-editorial tracking-tight">
            Okulda Popüler Kitaplar
          </h1>
          <p
            className="text-xs sm:text-sm mt-0.5"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            Okulunuzda son dönemde en çok ödünç alınan kitaplar (kişisel bilgi
            içermez).
          </p>
        </div>
        <span
          className="text-xs font-semibold tabular-nums"
          style={{ color: "var(--farabi-text-muted)" }}
        >
          {books.length} kitap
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

      {books.length === 0 ? (
        <div
          data-testid="student-popular-books-empty"
          className="farabi-sheet p-6 text-center space-y-2"
        >
          <p
            className="text-sm font-semibold"
            style={{ color: "var(--farabi-text)" }}
          >
            Okulunuzda henüz ödünç geçmişine göre öne çıkan kitap bulunmuyor.
          </p>
          <p
            className="text-xs max-w-md mx-auto"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            Kütüphaneden ödünç alımlar arttıkça en çok ilgi gören kitaplar
            burada anonim olarak listelenir.
          </p>
        </div>
      ) : (
        <ul
          data-testid="student-popular-books-list"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
        >
          {books.map((book) => {
            const shelfCodes = (book.shelves ?? []).map((s) => s.code);
            return (
              <li
                key={book.materialId}
                data-testid={`popular-book-card-${book.materialId}`}
                className="farabi-sheet p-3.5 flex gap-3 min-w-0"
                style={{ color: "var(--farabi-text)" }}
              >
                <BookCover
                  materialId={book.materialId}
                  title={book.title}
                  author={book.author}
                  deweyCode={book.deweyCode}
                  schoolName={schoolName}
                  coverUrl={materialCoverUrl(book.materialId, book)}
                  size="md"
                />
                <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <span
                      className="inline-block max-w-full truncate rounded px-2 py-0.5 text-[10px] font-bold"
                      style={{
                        backgroundColor: "var(--farabi-gold-soft)",
                        color: "var(--farabi-gold-text)",
                      }}
                    >
                      {book.reasonLabel}
                    </span>
                    <h2 className="font-editorial text-sm font-bold leading-snug line-clamp-2 break-words">
                      {book.title}
                    </h2>
                    <p
                      className="text-xs truncate"
                      style={{ color: "var(--farabi-text-muted)" }}
                    >
                      {book.author ?? "Yazar belirtilmemiş"}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold tabular-nums">
                    <span
                      className="rounded px-1.5 py-0.5"
                      style={
                        book.availableCopies > 0
                          ? {
                              backgroundColor: "var(--farabi-teal-soft)",
                              color: "var(--farabi-teal-text)",
                            }
                          : {
                              backgroundColor: "var(--farabi-surface-subtle)",
                              color: "var(--farabi-text-muted)",
                              border: "1px solid var(--farabi-border)",
                            }
                      }
                    >
                      {book.availableCopies > 0
                        ? `Rafta (${book.availableCopies})`
                        : "Ödünçte"}
                    </span>
                    {shelfCodes.length > 0 && (
                      <span
                        className="rounded px-1.5 py-0.5 font-mono"
                        style={{
                          backgroundColor: "var(--farabi-surface-subtle)",
                          color: "var(--farabi-text)",
                          border: "1px solid var(--farabi-border)",
                        }}
                      >
                        Raf: {shelfCodes.join(", ")}
                      </span>
                    )}
                    {book.pageCount !== null && (
                      <span style={{ color: "var(--farabi-text-muted)" }}>
                        {book.pageCount} s.
                      </span>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
