import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  MATERIAL_TYPES,
  MATERIAL_TYPE_LABELS_TR,
  type MaterialSummaryDto,
  type PaginatedMeta,
} from "@farabi/shared";
import { createMaterial, searchCatalog } from "../lib/inventory-client";
import { materialCoverUrl } from "../lib/cover-url";
import { EMPTY_MATERIAL_FORM, newMaterialInput } from "../lib/material-form";
import { isAbortError } from "../lib/pagination";
import { BookCover } from "./BookCover";
import CameraBarcodeScannerModal from "./CameraBarcodeScannerModal";
import { CameraIcon, SearchIcon } from "./Icons";
import { MaterialFields } from "./MaterialFields";
import { PaginationControls } from "./PaginationControls";

interface CatalogPageProps {
  canMutate: boolean;
  onSelectMaterial: (schoolMaterialId: string) => void;
}

const DEFAULT_LIMIT = 25;

export default function CatalogPage({
  canMutate,
  onSelectMaterial,
}: CatalogPageProps) {
  const [queryText, setQueryText] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [materialType, setMaterialType] = useState<string>("");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<MaterialSummaryDto[]>([]);
  const [meta, setMeta] = useState<PaginatedMeta>({
    page: 1,
    limit: DEFAULT_LIMIT,
    total: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Create Material form state (Librarian / School Admin only)
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newMaterial, setNewMaterial] = useState(EMPTY_MATERIAL_FORM);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [cameraTarget, setCameraTarget] = useState<"search" | "isbn" | null>(
    null,
  );
  const latestLoadRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const loadCatalog = useCallback(async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const loadId = ++latestLoadRef.current;
    const isLatest = () =>
      loadId === latestLoadRef.current && !controller.signal.aborted;

    setLoading(true);
    setErrorMessage(null);
    try {
      const response = await searchCatalog(
        {
          page,
          limit: DEFAULT_LIMIT,
          q: appliedQuery || undefined,
          materialType: materialType || undefined,
        },
        { signal: controller.signal },
      );
      if (!isLatest()) return;
      setItems(response.items);
      setMeta(response.meta);
      if (page > 1 && page > response.meta.totalPages) {
        setPage(Math.max(1, response.meta.totalPages));
      }
    } catch (err) {
      if (!isLatest() || isAbortError(err)) return;
      setErrorMessage(
        err instanceof Error ? err.message : "Katalog verileri yüklenemedi.",
      );
    } finally {
      if (isLatest()) {
        setLoading(false);
      }
    }
  }, [page, appliedQuery, materialType]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPage(1);
    setAppliedQuery(queryText.trim());
  };

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCreating(true);
    setCreateError(null);
    try {
      const created = await createMaterial(newMaterialInput(newMaterial));
      setNewMaterial(EMPTY_MATERIAL_FORM);
      setShowCreateForm(false);
      setPage(1);
      await loadCatalog();
      onSelectMaterial(created.schoolMaterialId);
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : "Materyal kaydedilemedi.",
      );
    } finally {
      setCreating(false);
    }
  };

  return (
    <section aria-label="Katalog">
      <div
        className="flex flex-wrap items-center justify-between gap-3 pb-2.5 mb-4 border-b"
        style={{ borderColor: "var(--farabi-border)" }}
      >
        <div>
          <h1 className="text-xl font-bold font-editorial tracking-tight">
            Katalog
          </h1>
          <p className="text-xs tabular-nums" style={{ color: "var(--farabi-text-muted)" }}>
            Toplam {meta.total} eser
          </p>
        </div>
        {canMutate && (
          <button
            type="button"
            onClick={() => setShowCreateForm((prev) => !prev)}
            data-testid="new-material-button"
            className="farabi-btn-primary rounded px-3.5 py-1.5 text-sm font-semibold cursor-pointer"
          >
            {showCreateForm ? "Formu Kapat" : "+ Yeni Materyal"}
          </button>
        )}
      </div>

      {canMutate && showCreateForm && (
        <form
          onSubmit={handleCreateSubmit}
          data-testid="create-material-form"
          className="farabi-sheet p-4 mb-5 space-y-3"
        >
          <h2 className="text-sm font-bold">Yeni Eser Ekle</h2>
          {createError && (
            <div
              role="alert"
              className="rounded border p-2.5 text-sm"
              style={{
                backgroundColor: "var(--farabi-danger-soft)",
                borderColor: "var(--farabi-danger)",
                color: "var(--farabi-danger-text)",
              }}
            >
              {createError}
            </div>
          )}

          <MaterialFields
            values={newMaterial}
            onChange={setNewMaterial}
            authorRequired
            onScanIsbn={() => setCameraTarget("isbn")}
          />

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={creating}
              data-testid="create-material-submit"
              className="farabi-btn-primary rounded px-4 py-1.5 text-sm font-semibold cursor-pointer"
            >
              {creating ? "Kaydediliyor..." : "Materyali Kaydet"}
            </button>
          </div>
        </form>
      )}

      <form
        onSubmit={handleSearchSubmit}
        className="flex flex-wrap items-center gap-2 mb-3"
      >
        <div className="relative w-full sm:w-auto sm:flex-1 min-w-0 sm:min-w-52">
          <span
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            <SearchIcon width={16} height={16} />
          </span>
          <input
            type="search"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Başlık, yazar, ISBN veya Dewey kodu ara..."
            aria-label="Katalog arama"
            data-testid="catalog-search"
            className="farabi-input w-full rounded pl-9 pr-3 py-2 sm:py-1.5 text-sm min-h-[44px] sm:min-h-0"
          />
        </div>
        <select
          value={materialType}
          onChange={(e) => {
            setMaterialType(e.target.value);
            setPage(1);
          }}
          aria-label="Materyal türü filtresi"
          data-testid="catalog-type-filter"
          className="farabi-input flex-1 sm:flex-none rounded px-3 py-2 sm:py-1.5 text-sm min-h-[44px] sm:min-h-0"
        >
          <option value="">Tüm Türler</option>
          {MATERIAL_TYPES.map((type) => (
            <option key={type} value={type}>
              {MATERIAL_TYPE_LABELS_TR[type]}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setCameraTarget("search")}
          data-testid="catalog-search-camera-button"
          className="farabi-btn-secondary inline-flex items-center justify-center gap-1.5 rounded px-3 py-2 sm:py-1.5 text-sm font-semibold cursor-pointer min-h-[44px] sm:min-h-0 shrink-0 whitespace-nowrap"
        >
          <CameraIcon width={15} height={15} />
          <span>Kamera</span>
        </button>
        <button
          type="submit"
          data-testid="catalog-search-submit"
          className="farabi-btn-secondary rounded px-4 py-2 sm:px-3.5 sm:py-1.5 text-sm font-semibold cursor-pointer min-h-[44px] sm:min-h-0 shrink-0"
        >
          Ara
        </button>
      </form>

      {errorMessage && (
        <div
          role="alert"
          className="rounded border p-3 mb-4 text-sm"
          style={{
            backgroundColor: "var(--farabi-danger-soft)",
            borderColor: "var(--farabi-danger)",
            color: "var(--farabi-danger-text)",
          }}
        >
          {errorMessage}
        </div>
      )}

      <div className="farabi-sheet overflow-x-auto">
          <table
            data-testid="catalog-table"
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
                <th className="px-3 py-2.5 font-bold">Başlık / Yazar</th>
                <th className="hidden sm:table-cell px-3 py-2.5 font-bold">
                  ISBN / Tür
                </th>
                <th className="px-2 sm:px-3 py-2.5 font-bold">Müsaitlik</th>
                <th className="px-2 sm:px-3 py-2.5 font-bold text-right">
                  İşlem
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-3 py-6 text-center text-sm"
                    style={{ color: "var(--farabi-text-muted)" }}
                  >
                    Katalog yükleniyor...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-3 py-6 text-center text-sm"
                    style={{ color: "var(--farabi-text-muted)" }}
                  >
                    Filtrelere uyan eser yok.
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const hasAvailable = item.availableCopies > 0;
                  return (
                    <tr
                      key={item.schoolMaterialId}
                      data-testid="catalog-row"
                      className="border-t"
                      style={{ borderColor: "var(--farabi-border)" }}
                    >
                      <td className="px-3 py-2 min-w-0">
                        <div className="flex items-start gap-3 min-w-0">
                          <BookCover
                            materialId={item.schoolMaterialId}
                            title={item.title}
                            author={item.author}
                            deweyCode={item.deweyCode}
                            coverUrl={materialCoverUrl(
                              item.schoolMaterialId,
                              item,
                            )}
                            size="xs"
                          />
                          <div className="min-w-0 break-words">
                            <p
                              className="font-semibold leading-snug"
                              style={{ color: "var(--farabi-text)" }}
                            >
                              {item.title}
                            </p>
                            <p
                              className="text-xs mt-0.5"
                              style={{ color: "var(--farabi-text-muted)" }}
                            >
                              {item.author ?? "Yazar belirtilmemiş"}
                              {item.publisher ? ` · ${item.publisher}` : ""}
                              {item.publicationYear
                                ? ` (${item.publicationYear})`
                                : ""}
                            </p>
                            <p
                              className="sm:hidden text-xs mt-0.5 tabular-nums"
                              style={{ color: "var(--farabi-text-muted)" }}
                            >
                              {MATERIAL_TYPE_LABELS_TR[item.materialType]}
                              {item.isbn ? ` · ${item.isbn}` : ""}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="hidden sm:table-cell px-3 py-2.5 text-xs">
                        <p className="font-mono tabular-nums font-medium">
                          {item.isbn ?? "—"}
                        </p>
                        <p style={{ color: "var(--farabi-text-muted)" }}>
                          {MATERIAL_TYPE_LABELS_TR[item.materialType]}
                          {item.deweyCode ? ` · ${item.deweyCode}` : ""}
                        </p>
                      </td>
                      <td className="px-2 sm:px-3 py-2.5">
                        <span
                          data-testid="material-availability-badge"
                          className="inline-block rounded px-2 py-0.5 text-xs font-bold whitespace-nowrap tabular-nums"
                          style={
                            hasAvailable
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
                          Müsait: {item.availableCopies}/{item.totalCopies}
                        </span>
                        {item.shelfSummary && item.shelfSummary.length > 0 && (
                          <span
                            className="block text-[11px] font-bold font-mono tabular-nums mt-1"
                            style={{ color: "var(--farabi-text-muted)" }}
                          >
                            Raf: {item.shelfSummary.map((s) => s.code).join(", ")}
                          </span>
                        )}
                        {!item.isLoanable && (
                          <span
                            className="block text-xs mt-1"
                            style={{ color: "var(--farabi-text-muted)" }}
                          >
                            Ödünç verilmez
                          </span>
                        )}
                      </td>
                      <td className="px-2 sm:px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => onSelectMaterial(item.schoolMaterialId)}
                          data-testid="material-detail-button"
                          className="farabi-btn-secondary rounded px-3 py-2 sm:py-1 text-xs font-semibold cursor-pointer min-h-[44px] sm:min-h-0"
                        >
                          Detay
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

      <PaginationControls
        page={page}
        totalPages={meta.totalPages}
        onPageChange={setPage}
        disabled={loading}
        ariaLabel="Katalog sayfalama"
        className="mt-4"
      />
      <CameraBarcodeScannerModal
        open={cameraTarget !== null}
        title={
          cameraTarget === "isbn"
            ? "ISBN Barkodu Okut"
            : "Katalogda Barkod / ISBN Okut"
        }
        hint={
          cameraTarget === "isbn"
            ? "Kitabın arka kapağındaki ISBN barkodunu çerçeve içine hizalayın."
            : "ISBN veya demirbaş barkodunu çerçeve içine hizalayın."
        }
        onDetected={(value) => {
          const target = cameraTarget;
          setCameraTarget(null);
          if (target === "isbn") {
            setNewMaterial((prev) => ({ ...prev, isbn: value }));
          } else {
            setQueryText(value);
            setPage(1);
            setAppliedQuery(value);
          }
        }}
        onClose={() => setCameraTarget(null)}
      />
    </section>
  );
}
