import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { flushSync } from "react-dom";
import {
  COPY_CONDITION_LABELS_TR,
  COPY_LOAN_STATUS_LABELS_TR,
  MATERIAL_TYPE_LABELS_TR,
  formatShelfSuggestionLabel,
  inferDos20Category,
  rankShelvesForDewey,
  type LibraryUnitDto,
  type MaterialDetailDto,
  type MaterialSummaryDto,
  type ShelfLocationDto,
} from "@farabi/shared";
import { formatApiError } from "../lib/api-client";
import { compressBookCoverFile } from "../lib/image-compress";
import {
  createCopy,
  deleteCopy,
  deleteMaterial,
  deleteMaterialCover,
  fetchMaterialCoverByIsbn,
  getMaterialDetail,
  listShelves,
  listUnits,
  updateCopy,
  uploadMaterialCover,
} from "../lib/inventory-client";
import { BookCover } from "./BookCover";
import {
  CreateDamageReportDialog,
  type CreateDamageCopyPreset,
} from "./DamageReportDialogs";
import { EditMaterialDialog } from "./EditMaterialDialog";
import {
  downloadLabelsPdf,
  triggerBrowserDownload,
} from "../lib/transfer-client";
import { materialCoverUrl } from "../lib/cover-url";

/** Uploading and removing both keep the server from changing the cover later. */
const COVER_BY_STAFF = { status: "manual", source: null, queued: false } as const;

interface MaterialDetailPageProps {
  schoolMaterialId: string;
  isDeskRole: boolean;
  canMutate: boolean;
  schoolName: string;
  onBack: () => void;
  onOpenDamageReports?: (assetNumber?: string) => void;
}

export default function MaterialDetailPage({
  schoolMaterialId,
  isDeskRole,
  canMutate,
  schoolName,
  onBack,
  onOpenDamageReports,
}: MaterialDetailPageProps) {
  const [material, setMaterial] = useState<MaterialDetailDto | null>(null);
  const [units, setUnits] = useState<LibraryUnitDto[]>([]);
  const [shelves, setShelves] = useState<ShelfLocationDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [downloadingLabels, setDownloadingLabels] = useState(false);
  const [editing, setEditing] = useState(false);
  const [damageTargetCopy, setDamageTargetCopy] =
    useState<CreateDamageCopyPreset | null>(null);

  // Add Copy form state
  const [selectedUnitId, setSelectedUnitId] = useState("");
  const [selectedShelfId, setSelectedShelfId] = useState("");
  const [assetNumberInput, setAssetNumberInput] = useState("");
  const [notesInput, setNotesInput] = useState("");
  const [donorNoteInput, setDonorNoteInput] = useState("");
  const [submittingCopy, setSubmittingCopy] = useState(false);

  // Restoring a lost copy
  const [restoringCopyId, setRestoringCopyId] = useState<string | null>(null);
  const actionResultRef = useRef<HTMLDivElement>(null);

  // Book cover upload state
  const [savingCover, setSavingCover] = useState(false);
  const coverFileInputRef = useRef<HTMLInputElement | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const detail = await getMaterialDetail(schoolMaterialId);
      setMaterial(detail);

      if (canMutate) {
        const [unitsResp, shelvesResp] = await Promise.all([
          listUnits(),
          listShelves({ includeInactive: false }),
        ]);
        const activeUnits = unitsResp.items.filter((u) => u.isActive);
        setUnits(activeUnits);
        setShelves(shelvesResp.items);
        setSelectedUnitId((current) =>
          current && activeUnits.some((u) => u.id === current)
            ? current
            : (activeUnits[0]?.id ?? ""),
        );
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Materyal bilgileri yüklenemedi.",
      );
    } finally {
      setLoading(false);
    }
  }, [schoolMaterialId, canMutate]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAddCopy = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedUnitId) {
      setActionError("Lütfen bir kütüphane birimi seçin.");
      return;
    }
    setSubmittingCopy(true);
    setActionError(null);
    try {
      await createCopy({
        schoolMaterialId,
        unitId: selectedUnitId,
        shelfLocationId: selectedShelfId || null,
        assetNumber: assetNumberInput.trim() || undefined,
        notes: notesInput.trim() || undefined,
        donorNote: donorNoteInput.trim() || undefined,
      });
      setAssetNumberInput("");
      setSelectedShelfId("");
      setNotesInput("");
      setDonorNoteInput("");
      await loadData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Nüsha eklenemedi.",
      );
    } finally {
      setSubmittingCopy(false);
    }
  };

  const handleCopyShelfChange = async (
    copyId: string,
    shelfLocationId: string,
  ) => {
    setActionError(null);
    try {
      await updateCopy(copyId, { shelfLocationId: shelfLocationId || null });
      await loadData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Raf konumu güncellenemedi.",
      );
    }
  };

  const handleCoverFileChange = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setSavingCover(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const compressed = await compressBookCoverFile(file);
      const res = await uploadMaterialCover(schoolMaterialId, compressed);
      setMaterial((prev) =>
        prev ? { ...prev, ...res, coverOrigin: COVER_BY_STAFF } : prev,
      );
      setActionSuccess("Kitap kapağı güncellendi.");
    } catch (err) {
      setActionError(formatApiError(err, "Kitap kapağı yüklenemedi."));
    } finally {
      setSavingCover(false);
    }
  };

  const handleRemoveCover = async () => {
    setSavingCover(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const res = await deleteMaterialCover(schoolMaterialId);
      setMaterial((prev) =>
        prev ? { ...prev, ...res, coverOrigin: COVER_BY_STAFF } : prev,
      );
      setActionSuccess("Kitap kapağı kaldırıldı.");
    } catch (err) {
      setActionError(formatApiError(err, "Kitap kapağı kaldırılamadı."));
    } finally {
      setSavingCover(false);
    }
  };

  const handleFetchCoverByIsbn = async () => {
    setSavingCover(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const res = await fetchMaterialCoverByIsbn(schoolMaterialId);
      setMaterial((prev) =>
        prev
          ? {
              ...prev,
              ...res,
              coverOrigin: { status: "fetched", source: null, queued: false },
            }
          : prev,
      );
      setActionSuccess("ISBN üzerinden kitap kapağı getirildi ve kaydedildi.");
    } catch (err) {
      setActionError(
        formatApiError(err, "ISBN üzerinden kapak getirilemedi."),
      );
    } finally {
      setSavingCover(false);
    }
  };

  const handleCopyFound = async (copyId: string, assetNumber: string) => {
    setRestoringCopyId(copyId);
    setActionError(null);
    setActionSuccess(null);
    let success: string | null = null;
    let failure: string | null = null;
    try {
      const copy = await updateCopy(copyId, { loanStatus: "available" });
      success =
        copy.loanStatus === "reserved"
          ? `${assetNumber} bulundu ve sıradaki öğrenci için ayrıldı.`
          : `${assetNumber} bulundu ve kayıp durumundan çıkarıldı.`;
    } catch (err) {
      failure = formatApiError(err, "Nüsha kayıp durumundan çıkarılamadı.");
    }
    // After a refusal too: a colleague may have restored the copy first.
    const latest = await getMaterialDetail(schoolMaterialId).catch(() => null);
    flushSync(() => {
      if (latest) setMaterial(latest);
      setActionSuccess(success);
      setActionError(failure);
      setRestoringCopyId(null);
    });
    // The button is gone with the lost status, and the message is far above a long list.
    actionResultRef.current?.focus();
  };

  const handleSoftDeleteCopy = async (copyId: string) => {
    setActionError(null);
    try {
      await deleteCopy(copyId);
      await loadData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Nüsha pasife alınamadı.",
      );
    }
  };

  const handleDeleteMaterial = async () => {
    setActionError(null);
    setActionSuccess(null);
    try {
      await deleteMaterial(schoolMaterialId);
      onBack();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Materyal silinemedi.",
      );
    }
  };

  const handleDownloadMaterialLabels = async () => {
    setDownloadingLabels(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const file = await downloadLabelsPdf({
        schoolMaterialId,
        layout: "a4_3x8",
        includeSpineLabel: true,
      });
      triggerBrowserDownload(file);
      setActionSuccess(`"${file.filename}" etiket PDF dosyası indirildi.`);
    } catch (err) {
      setActionError(formatApiError(err, "Etiket PDF dosyası indirilemedi."));
    } finally {
      setDownloadingLabels(false);
    }
  };

  const handleEdited = async (updated: MaterialSummaryDto) => {
    setEditing(false);
    setMaterial((prev) => (prev ? { ...prev, ...updated } : prev));
    setActionSuccess("Eser bilgileri güncellendi.");
    // The server may now look for a cover, which only the details say.
    const latest = await getMaterialDetail(schoolMaterialId).catch(() => null);
    if (latest) setMaterial(latest);
  };

  if (loading) {
    return (
      <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
        Materyal detayları yükleniyor...
      </p>
    );
  }

  if (errorMessage || !material) {
    return (
      <div className="space-y-3">
        <button
          type="button"
          onClick={onBack}
          className="rounded border px-3 py-1 text-xs font-semibold cursor-pointer"
          style={{
            backgroundColor: "var(--surface-page)",
            borderColor: "var(--border-default)",
            color: "var(--text-primary)",
          }}
        >
          ← Kataloğa Dön
        </button>
        <div
          role="alert"
          className="rounded border p-3 text-sm"
          style={{
            backgroundColor: "var(--alert-bg)",
            borderColor: "var(--alert-border)",
            color: "var(--alert-fg)",
          }}
        >
          {errorMessage ?? "Materyal bulunamadı."}
        </div>
      </div>
    );
  }

  return (
    <section aria-label="Materyal Detayı" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          data-testid="back-to-catalog"
          className="farabi-btn-secondary rounded px-3 py-2 sm:py-1 text-xs font-semibold cursor-pointer min-h-[44px] sm:min-h-0"
        >
          ← Kataloğa Dön
        </button>
        {canMutate && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActionError(null);
                setActionSuccess(null);
                setEditing(true);
              }}
              data-testid="edit-material-button"
              className="farabi-btn-primary rounded px-3 py-1 text-xs font-semibold cursor-pointer"
            >
              Bilgileri Düzenle
            </button>
            <button
              type="button"
              onClick={handleDownloadMaterialLabels}
              disabled={downloadingLabels || material.totalCopies === 0}
              data-testid="material-labels-pdf-button"
              className="farabi-btn-secondary rounded px-3 py-1 text-xs font-semibold cursor-pointer"
            >
              {downloadingLabels ? "PDF Hazırlanıyor..." : "Etiket PDF İndir"}
            </button>
            <button
              type="button"
              onClick={handleDeleteMaterial}
              data-testid="delete-material-button"
              className="farabi-btn-danger rounded px-3 py-1 text-xs font-semibold cursor-pointer"
            >
              Materyali Pasife Al
            </button>
          </div>
        )}
      </div>

      {actionSuccess && (
        <div
          ref={actionResultRef}
          tabIndex={-1}
          role="status"
          data-testid="material-action-success"
          className="rounded border p-3 text-sm"
          style={{
            backgroundColor: "var(--farabi-teal-soft)",
            borderColor: "var(--farabi-teal)",
            color: "var(--farabi-teal-text)",
          }}
        >
          {actionSuccess}
        </div>
      )}

      {actionError && (
        <div
          ref={actionResultRef}
          tabIndex={-1}
          role="alert"
          className="rounded border p-3 text-sm"
          style={{
            backgroundColor: "var(--farabi-danger-soft)",
            borderColor: "var(--farabi-danger)",
            color: "var(--farabi-danger-text)",
          }}
        >
          {actionError}
        </div>
      )}

      {/* Bibliographic Metadata Card (Material != Copy) */}
      {(() => {
        const hasAvailable = material.availableCopies > 0;
        const donatedCopyCount = (material.copies ?? []).filter(
          (c) => Boolean(c.donorNote && c.donorNote.trim().length > 0),
        ).length;
        const canFetchIsbnCover = !savingCover && Boolean(material.isbn);
        return (
          <div className="farabi-sheet p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-4 min-w-0">
                <div className="flex flex-col items-center gap-2 shrink-0">
                  <BookCover
                    materialId={material.schoolMaterialId}
                    title={material.title}
                    author={material.author}
                    deweyCode={material.deweyCode}
                    schoolName={schoolName}
                    coverUrl={materialCoverUrl(
                      material.schoolMaterialId,
                      material,
                    )}
                    size="lg"
                  />
                  {canMutate && (
                    <div className="flex flex-col items-center gap-1 w-32">
                      <input
                        ref={coverFileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        data-testid="material-cover-upload-input"
                        onChange={handleCoverFileChange}
                        className="sr-only"
                      />
                      <button
                        type="button"
                        disabled={savingCover}
                        onClick={() => coverFileInputRef.current?.click()}
                        data-testid="material-cover-upload-button"
                        className="farabi-btn-secondary w-full rounded px-2 py-1 text-[11px] font-semibold cursor-pointer"
                      >
                        {savingCover ? "Kaydediliyor..." : "Kapak Yükle"}
                      </button>
                      <button
                        type="button"
                        disabled={!canFetchIsbnCover}
                        title={
                          material.isbn
                            ? "ISBN ile kapağı indirip yerel olarak kaydeder."
                            : "Bu eserde kayıtlı ISBN yok."
                        }
                        onClick={() => void handleFetchCoverByIsbn()}
                        data-testid="material-cover-fetch-isbn-btn"
                        className="w-full rounded border px-2 py-1 text-[11px] font-semibold cursor-pointer"
                        style={
                          canFetchIsbnCover
                            ? {
                                backgroundColor: "var(--farabi-primary-soft)",
                                borderColor: "var(--farabi-primary)",
                                color: "var(--farabi-primary-text)",
                              }
                            : {
                                backgroundColor: "var(--farabi-disabled-bg)",
                                borderColor: "var(--farabi-disabled-border)",
                                color: "var(--farabi-disabled-fg)",
                              }
                        }
                      >
                        ISBN'den Kapak Getir
                      </button>
                      {material.hasCover && (
                        <button
                          type="button"
                          disabled={savingCover}
                          onClick={handleRemoveCover}
                          data-testid="material-cover-remove-button"
                          className="farabi-btn-danger w-full rounded px-2 py-1 text-[11px] font-semibold cursor-pointer"
                        >
                          Kapağı Kaldır
                        </button>
                      )}
                      {(material.coverOrigin?.status === "fetched" ||
                        material.coverOrigin?.queued) && (
                        <p
                          data-testid="material-cover-origin"
                          className="text-[11px] text-center"
                          style={{ color: "var(--farabi-text-muted)" }}
                        >
                          {material.hasCover
                            ? "Kapak internetten eklendi. Yanlışsa kaldırıp yenisini yükleyebilirsiniz."
                            : "Kapak internette aranacak."}
                        </p>
                      )}
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <p
                    className="text-[11px] font-bold uppercase tracking-wider mb-1"
                    style={{ color: "var(--farabi-text-muted)" }}
                  >
                    Bibliyografik Kayıt
                  </p>
                  <h1
                    className="font-editorial text-xl sm:text-2xl font-bold leading-snug break-words"
                    data-testid="material-detail-title"
                  >
                    {material.title}
                  </h1>
                  <p
                    className="text-sm mt-1"
                    style={{ color: "var(--farabi-text-muted)" }}
                  >
                    {material.author ?? "Yazar belirtilmemiş"}
                  </p>
                  {donatedCopyCount > 0 && (
                    <span
                      data-testid="material-donor-badge"
                      className="inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold mt-2 tabular-nums"
                      style={{
                        backgroundColor: "var(--farabi-gold-soft)",
                        color: "var(--farabi-gold-text)",
                      }}
                    >
                      Bağış Nüshası ({donatedCopyCount})
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <span
                  data-testid="material-copy-count"
                  className="rounded px-2.5 py-1 text-xs font-bold tabular-nums"
                  style={{
                    backgroundColor: "var(--farabi-primary-soft)",
                    color: "var(--farabi-primary-text)",
                  }}
                >
                  {material.totalCopies} Nüsha
                </span>
                <span
                  className="rounded px-2.5 py-1 text-xs font-bold tabular-nums"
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
                  Müsait: {material.availableCopies}/{material.totalCopies}
                </span>
              </div>
            </div>

            <dl
              className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-3.5 border-t text-xs"
              style={{ borderColor: "var(--farabi-border)" }}
            >
              <div>
                <dt style={{ color: "var(--farabi-text-muted)" }}>ISBN</dt>
                <dd className="font-semibold font-mono tabular-nums mt-0.5">
                  {material.isbn ?? "—"}
                </dd>
              </div>
              <div>
                <dt style={{ color: "var(--farabi-text-muted)" }}>Tür</dt>
                <dd className="font-semibold mt-0.5">
                  {MATERIAL_TYPE_LABELS_TR[material.materialType]}
                </dd>
              </div>
              <div>
                <dt style={{ color: "var(--farabi-text-muted)" }}>
                  Yayınevi / Yıl
                </dt>
                <dd className="font-semibold tabular-nums mt-0.5">
                  {material.publisher ?? "—"}
                  {material.publicationYear
                    ? ` (${material.publicationYear})`
                    : ""}
                </dd>
              </div>
              <div>
                <dt style={{ color: "var(--farabi-text-muted)" }}>
                  Ödünç Durumu
                </dt>
                <dd className="font-semibold mt-0.5">
                  {material.isLoanable
                    ? "Ödünç Verilebilir"
                    : "Ödünç Verilmez"}
                </dd>
              </div>
              {material.pageCount != null && (
                <div>
                  <dt style={{ color: "var(--farabi-text-muted)" }}>
                    Sayfa Sayısı
                  </dt>
                  <dd className="font-semibold tabular-nums mt-0.5">
                    {material.pageCount}
                  </dd>
                </div>
              )}
              {material.deweyCode && (
                <div>
                  <dt style={{ color: "var(--farabi-text-muted)" }}>
                    Dewey (DOS 20)
                  </dt>
                  <dd className="font-semibold tabular-nums mt-0.5">
                    <span className="font-mono">{material.deweyCode}</span>
                    {(() => {
                      const dosCategory = inferDos20Category(material.deweyCode);
                      return dosCategory ? ` — ${dosCategory}` : "";
                    })()}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        );
      })()}

      {/* Physical Copies Section (Desk roles only) */}
      {isDeskRole && (() => {
        const unitShelvesForAdd = shelves.filter(
          (s) => !selectedUnitId || s.libraryUnitId === selectedUnitId,
        );
        const addUnitSuggestions = rankShelvesForDewey(
          material.deweyCode,
          unitShelvesForAdd,
        );
        const addSuggestions = (
          addUnitSuggestions.length > 0
            ? addUnitSuggestions
            : rankShelvesForDewey(material.deweyCode, shelves)
        ).slice(0, 3);
        const formatOption = (s: ShelfLocationDto) => {
          const detail = s.category || s.label;
          let text = s.code;
          if (detail) text += ` — ${detail}`;
          if (s.deweyRange) text += ` (${s.deweyRange})`;
          return text;
        };

        return (
        <div className="space-y-3.5">
          <h2 className="text-base font-bold font-editorial">Fiziksel Nüshalar</h2>

          {canMutate && (
            <form
              onSubmit={handleAddCopy}
              data-testid="add-copy-form"
              className="farabi-sheet p-4 space-y-3"
            >
              <h3 className="text-sm font-bold">Yeni Nüsha Ekle</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label
                    htmlFor="copy-unit-select"
                    className="block text-xs font-semibold mb-1"
                  >
                    Kütüphane Birimi *
                  </label>
                  <select
                    id="copy-unit-select"
                    required
                    value={selectedUnitId}
                    onChange={(e) => {
                      setSelectedUnitId(e.target.value);
                      setSelectedShelfId("");
                    }}
                    data-testid="copy-unit-select"
                    className="farabi-input w-full rounded px-3 py-1.5 text-sm"
                  >
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="copy-shelf-select"
                    className="block text-xs font-semibold mb-1"
                  >
                    Raf Konumu (İsteğe bağlı)
                  </label>
                  <select
                    id="copy-shelf-select"
                    value={selectedShelfId}
                    onChange={(e) => setSelectedShelfId(e.target.value)}
                    data-testid="copy-shelf-select"
                    className="farabi-input w-full rounded px-3 py-1.5 text-sm"
                  >
                    <option value="">Raf atanmadı</option>
                    {unitShelvesForAdd.map((s) => (
                      <option key={s.id} value={s.id}>
                        {formatOption(s)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="copy-asset-input"
                    className="block text-xs font-semibold mb-1"
                  >
                    Demirbaş No (İsteğe bağlı)
                  </label>
                  <input
                    id="copy-asset-input"
                    type="text"
                    value={assetNumberInput}
                    onChange={(e) => setAssetNumberInput(e.target.value)}
                    placeholder="Boş bırakılırsa otomatik üretilir"
                    data-testid="copy-asset-input"
                    className="farabi-input w-full rounded px-3 py-1.5 text-sm font-mono tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="copy-notes-input"
                    className="block text-xs font-semibold mb-1"
                  >
                    Notlar
                  </label>
                  <input
                    id="copy-notes-input"
                    type="text"
                    value={notesInput}
                    onChange={(e) => setNotesInput(e.target.value)}
                    data-testid="copy-notes-input"
                    className="farabi-input w-full rounded px-3 py-1.5 text-sm"
                  />
                </div>
              </div>

              {addSuggestions.length > 0 && (
                <div
                  data-testid="add-copy-shelf-suggestions"
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {addSuggestions.map(({ shelf: suggested }) => {
                    const isSelected = selectedShelfId === suggested.id;
                    return (
                      <button
                        key={suggested.id}
                        type="button"
                        data-testid={`suggest-shelf-add-${suggested.code}`}
                        onClick={() => {
                          if (suggested.libraryUnitId !== selectedUnitId) {
                            setSelectedUnitId(suggested.libraryUnitId);
                          }
                          setSelectedShelfId(suggested.id);
                        }}
                        className={`${isSelected ? "farabi-btn-primary" : "farabi-btn-secondary"} rounded px-2.5 py-1 text-xs font-semibold cursor-pointer`}
                      >
                        {`Önerilen raf: ${formatShelfSuggestionLabel(suggested)}`}
                      </button>
                    );
                  })}
                </div>
              )}

              <div>
                <label
                  htmlFor="copy-donor-note-input"
                  className="block text-xs font-semibold mb-1"
                >
                  Bağışlayan Notu (İsteğe bağlı)
                </label>
                <input
                  id="copy-donor-note-input"
                  type="text"
                  maxLength={120}
                  value={donorNoteInput}
                  onChange={(e) => setDonorNoteInput(e.target.value)}
                  placeholder="Örn. 10-B'den Ayşe K. bağışı veya Anonim — telefon/T.C. yazmayınız"
                  data-testid="copy-donor-note-input"
                  className="farabi-input w-full rounded px-3 py-1.5 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={submittingCopy || units.length === 0}
                data-testid="add-copy-submit"
                className="farabi-btn-primary rounded px-4 py-1.5 text-sm font-semibold cursor-pointer"
              >
                {submittingCopy ? "Ekleniyor..." : "Nüsha Ekle"}
              </button>
            </form>
          )}

          <div className="farabi-sheet overflow-x-auto">
            <table
              data-testid="copies-table"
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
                  <th className="px-3 py-2 font-bold">Demirbaş</th>
                  <th className="px-3 py-2 font-bold">Birim / Raf</th>
                  <th className="px-3 py-2 font-bold">Ödünç Durumu</th>
                  <th className="px-3 py-2 font-bold">Kondisyon</th>
                  {canMutate && (
                    <th className="px-3 py-2 font-bold text-right">İşlem</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {!material.copies || material.copies.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canMutate ? 5 : 4}
                      className="px-3 py-5 text-center text-sm"
                      style={{ color: "var(--farabi-text-muted)" }}
                    >
                      Bu esere ait fiziksel nüsha henüz eklenmemiş.
                    </td>
                  </tr>
                ) : (
                  material.copies.map((copy) => {
                    const copyUnitShelves = shelves.filter(
                      (s) => s.libraryUnitId === copy.unitId,
                    );
                    const copySuggested = material.deweyCode
                      ? rankShelvesForDewey(material.deweyCode, copyUnitShelves)[0]
                          ?.shelf
                      : undefined;
                    const showCopySuggestion =
                      canMutate &&
                      copySuggested &&
                      copy.shelfLocationId !== copySuggested.id;
                    return (
                    <tr
                      key={copy.id}
                      className="border-t"
                      style={{ borderColor: "var(--farabi-border)" }}
                    >
                      <td className="px-3 py-2">
                        <div className="font-mono font-semibold tabular-nums">
                          {copy.assetNumber}
                        </div>
                        {copy.donorNote && (
                          <span
                            className="inline-block mt-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium"
                            style={{
                              backgroundColor: "var(--farabi-gold-soft)",
                              color: "var(--farabi-gold-text)",
                            }}
                          >
                            Bağış: {copy.donorNote}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div>{copy.unitName}</div>
                        {copy.shelfLocation && (
                          <span
                            data-testid="copy-shelf-badge"
                            className="inline-block mt-0.5 rounded px-1.5 py-0.5 text-[11px] font-bold font-mono tabular-nums"
                            style={{
                              backgroundColor: "var(--farabi-teal-soft)",
                              color: "var(--farabi-teal-text)",
                            }}
                          >
                            Raf: {copy.shelfLocation.code}
                            {copy.shelfLocation.category
                              ? ` · ${copy.shelfLocation.category}`
                              : ""}
                          </span>
                        )}
                        {canMutate && shelves.length > 0 && (
                          <div className="mt-1 space-y-1">
                            <select
                              aria-label={`${copy.assetNumber} raf konumu`}
                              value={copy.shelfLocationId ?? ""}
                              onChange={(e) =>
                                void handleCopyShelfChange(
                                  copy.id,
                                  e.target.value,
                                )
                              }
                              className="farabi-input rounded px-1.5 py-0.5 text-[11px]"
                            >
                              <option value="">Rafsız</option>
                              {/* `shelves` has active ones only; the copy may be on another. */}
                              {copy.shelfLocation &&
                                !shelves.some(
                                  (s) =>
                                    s.id === copy.shelfLocationId &&
                                    s.libraryUnitId === copy.unitId,
                                ) && (
                                  <option value={copy.shelfLocation.id}>
                                    {copy.shelfLocation.code}
                                    {shelves.some((s) => s.id === copy.shelfLocationId)
                                      ? ""
                                      : " (pasif)"}
                                  </option>
                                )}
                              {copyUnitShelves.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {formatOption(s)}
                                </option>
                              ))}
                            </select>
                            {showCopySuggestion && (
                              <div>
                                <button
                                  type="button"
                                  data-testid={`copy-suggest-shelf-${copy.assetNumber}`}
                                  onClick={() =>
                                    void handleCopyShelfChange(
                                      copy.id,
                                      copySuggested.id,
                                    )
                                  }
                                  className="farabi-btn-secondary rounded px-2 py-0.5 text-[11px] font-semibold cursor-pointer"
                                >
                                  {`Önerilen raf: ${formatShelfSuggestionLabel(copySuggested)}`}
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {copy.loanStatus === "withdrawn" ? (
                          <span
                            className="inline-block rounded px-2 py-0.5 text-xs font-semibold border"
                            style={{
                              backgroundColor: "var(--farabi-surface-subtle)",
                              borderColor: "var(--farabi-border-strong)",
                              color: "var(--farabi-text)",
                            }}
                          >
                            {COPY_LOAN_STATUS_LABELS_TR[copy.loanStatus]}
                          </span>
                        ) : (
                          COPY_LOAN_STATUS_LABELS_TR[copy.loanStatus]
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {copy.condition === "damaged" ? (
                          <span
                            className="inline-block rounded px-2 py-0.5 text-xs font-bold"
                            style={{
                              backgroundColor: "var(--farabi-danger-soft)",
                              color: "var(--farabi-danger-text)",
                            }}
                          >
                            {COPY_CONDITION_LABELS_TR[copy.condition]}
                          </span>
                        ) : copy.condition === "under_repair" ? (
                          <span
                            className="inline-block rounded px-2 py-0.5 text-xs font-bold"
                            style={{
                              backgroundColor: "var(--farabi-gold-soft)",
                              color: "var(--farabi-gold-text)",
                            }}
                          >
                            {COPY_CONDITION_LABELS_TR[copy.condition]}
                          </span>
                        ) : (
                          COPY_CONDITION_LABELS_TR[copy.condition]
                        )}
                      </td>
                      {canMutate && (
                        <td className="px-3 py-2 text-right space-x-1.5 whitespace-nowrap">
                          {copy.loanStatus === "lost" && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyFound(copy.id, copy.assetNumber)
                              }
                              disabled={restoringCopyId !== null}
                              aria-label={`${copy.assetNumber} bulundu`}
                              data-testid="copy-found-button"
                              className="farabi-btn-teal rounded px-2.5 py-1 text-xs font-semibold cursor-pointer"
                            >
                              Bulundu
                            </button>
                          )}
                          {copy.loanStatus === "available" &&
                            copy.condition === "good" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setActionError(null);
                                  setActionSuccess(null);
                                  setDamageTargetCopy({
                                    copyId: copy.id,
                                    assetNumber: copy.assetNumber,
                                    materialTitle: material.title,
                                  });
                                }}
                                aria-label={`${copy.assetNumber} için hasar bildir`}
                                data-testid="copy-report-damage-button"
                                className="farabi-btn-secondary rounded px-2.5 py-1 text-xs font-semibold cursor-pointer"
                              >
                                Hasar Bildir
                              </button>
                            )}
                          {(copy.condition === "damaged" ||
                            copy.condition === "under_repair") &&
                            copy.loanStatus !== "withdrawn" &&
                            onOpenDamageReports && (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenDamageReports(copy.assetNumber)
                                }
                                aria-label={`${copy.assetNumber} hasar kaydını yönet`}
                                data-testid="copy-manage-damage-button"
                                className="farabi-btn-secondary rounded px-2.5 py-1 text-xs font-semibold cursor-pointer"
                              >
                                Hasarı Yönet
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() => handleSoftDeleteCopy(copy.id)}
                            className="farabi-btn-secondary rounded px-2.5 py-1 text-xs font-semibold cursor-pointer"
                          >
                            Pasife Al
                          </button>
                        </td>
                      )}
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
        );
      })()}

      {editing && (
        <EditMaterialDialog
          material={material}
          onCancel={() => setEditing(false)}
          onSaved={(updated) => void handleEdited(updated)}
        />
      )}

      {damageTargetCopy && (
        <CreateDamageReportDialog
          presetCopy={damageTargetCopy}
          returnFocusRef={actionResultRef}
          onCancel={() => setDamageTargetCopy(null)}
          onCreated={(result) => {
            setDamageTargetCopy(null);
            setActionError(null);
            setActionSuccess(
              `${result.report.assetNumber} için hasar kaydı oluşturuldu.`,
            );
            void loadData();
            actionResultRef.current?.focus();
          }}
        />
      )}
    </section>
  );
}
