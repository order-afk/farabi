import { useEffect, useRef, useState, type ChangeEvent } from "react";
import {
  LABEL_PDF_LAYOUTS,
  LABEL_PDF_LAYOUT_LABELS_TR,
  MEB_COLUMN_LABELS_TR,
  type LabelPdfLayout,
  type LibraryUnitDto,
  type MebImportCommitResponse,
  type MebImportMode,
  type MebImportPreviewResponse,
  type MebImportPreviewRow,
} from "@farabi/shared";
import { formatApiError } from "../lib/api-client";
import { listUnits } from "../lib/inventory-client";
import {
  commitMebExcelImport,
  downloadLabelsPdf,
  downloadMebExcelExport,
  previewMebExcel,
  triggerBrowserDownload,
} from "../lib/transfer-client";

const PREVIEW_DISPLAY_LIMIT = 100;

const IMPORT_MODES: ReadonlyArray<{ value: MebImportMode; label: string; hint: string }> = [
  {
    value: "add_copies",
    label: "Yeni nüsha ekle",
    hint: "Her satır için bir nüsha eklenir; listede kitap sayısı sütunu varsa o kadar.",
  },
  {
    value: "update_metadata_only",
    label: "Yalnızca mevcut eserleri güncelle (yeni nüsha ekleme)",
    hint: "Kayıtlı eserlerin eksik ISBN, yazar, yayınevi ve yayın yılı tamamlanır. Aynı listeyi düzelterek yeniden yüklüyorsanız bunu seçin.",
  },
];

/** Rows that somebody should look at come first: a long list is only shown in part. */
function attentionRank(row: MebImportPreviewRow): number {
  if (row.status === "error") return 0;
  if (row.isIncomplete) return 1;
  return row.status === "warning" ? 2 : 3;
}

export default function TransferAndLabelsPage() {
  const [units, setUnits] = useState<LibraryUnitDto[]>([]);
  const [selectedImportUnitId, setSelectedImportUnitId] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [importMode, setImportMode] = useState<MebImportMode>("add_copies");
  const updatesOnly = importMode === "update_metadata_only";

  const [preview, setPreview] = useState<MebImportPreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [commitLoading, setCommitLoading] = useState(false);
  const [commitResult, setCommitResult] =
    useState<MebImportCommitResponse | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const [exportLoading, setExportLoading] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);

  const [labelUnitId, setLabelUnitId] = useState("");
  const [labelLayout, setLabelLayout] = useState<LabelPdfLayout>("a4_3x8");
  const [includeSpineLabel, setIncludeSpineLabel] = useState(true);
  const [labelLoading, setLabelLoading] = useState(false);
  const [labelError, setLabelError] = useState<string | null>(null);
  const [labelSuccess, setLabelSuccess] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    listUnits()
      .then((resp) => {
        if (!active) return;
        const activeUnits = resp.items.filter((u) => u.isActive);
        setUnits(activeUnits);
        setSelectedImportUnitId((cur) =>
          cur && activeUnits.some((u) => u.id === cur)
            ? cur
            : (activeUnits[0]?.id ?? ""),
        );
      })
      .catch((err) => {
        if (!active) return;
        setImportError(formatApiError(err, "Kütüphane birimleri yüklenemedi."));
      });
    return () => {
      active = false;
    };
  }, []);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setSelectedFile(file);
    setPreview(null);
    setCommitResult(null);
    setImportError(null);
  };

  const handleModeChange = (mode: MebImportMode) => {
    setImportMode(mode);
    // The preview says what the import would do in the other mode.
    setPreview(null);
    setCommitResult(null);
    setImportError(null);
  };

  const handlePreview = async () => {
    if (!selectedFile) {
      setImportError("Lütfen önce bir .xlsx Excel dosyası seçin.");
      return;
    }
    setPreviewLoading(true);
    setImportError(null);
    setCommitResult(null);
    try {
      const result = await previewMebExcel(selectedFile, importMode);
      setPreview(result);
    } catch (err) {
      setPreview(null);
      setImportError(formatApiError(err, "Excel önizlemesi alınamadı."));
    } finally {
      setPreviewLoading(false);
    }
  };

  const commitInFlightRef = useRef(false);

  const handleCommit = async () => {
    if (commitInFlightRef.current) {
      return;
    }
    if (!preview) {
      return;
    }
    if (!selectedImportUnitId) {
      setImportError("Lütfen geçerli bir hedef kütüphane birimi seçin.");
      return;
    }

    const validRows = preview.rows
      // Rows without a title are sent too, so that the server counts them.
      .filter((r) => r.status === "valid" || (updatesOnly && r.status === "warning"))
      .map((r) => ({
        assetNumber: r.assetNumber ?? undefined,
        isbn: r.isbn ?? undefined,
        title: r.title,
        author: r.author || undefined,
        publisher: r.publisher ?? undefined,
        publicationYear: r.publicationYear ?? undefined,
        copyCount: r.copyCount,
      }));

    if (validRows.length === 0) {
      setImportError("İçe aktarılacak geçerli satır bulunamadı.");
      return;
    }

    commitInFlightRef.current = true;
    setCommitLoading(true);
    setImportError(null);
    setCommitResult(null);
    try {
      const result = await commitMebExcelImport({
        unitId: selectedImportUnitId,
        rows: validRows,
        skipDuplicates: true,
        mode: importMode,
      });
      setCommitResult(result);
      setPreview(null);
      setSelectedFile(null);
    } catch (err) {
      setImportError(formatApiError(err, "İçe aktarım işlemi başarısız oldu."));
    } finally {
      commitInFlightRef.current = false;
      setCommitLoading(false);
    }
  };

  const handleExport = async () => {
    setExportLoading(true);
    setExportError(null);
    setExportSuccess(null);
    try {
      const file = await downloadMebExcelExport();
      triggerBrowserDownload(file);
      setExportSuccess(`"${file.filename}" dosyası indirilmeye hazır.`);
    } catch (err) {
      setExportError(formatApiError(err, "MEB Excel dosyası indirilemedi."));
    } finally {
      setExportLoading(false);
    }
  };

  const handleGenerateLabels = async () => {
    setLabelLoading(true);
    setLabelError(null);
    setLabelSuccess(null);
    try {
      const file = await downloadLabelsPdf({
        ...(labelUnitId ? { unitId: labelUnitId } : {}),
        layout: labelLayout,
        includeSpineLabel,
      });
      triggerBrowserDownload(file);
      setLabelSuccess(`"${file.filename}" etiket PDF dosyası indirildi.`);
    } catch (err) {
      setLabelError(formatApiError(err, "Etiket PDF dosyası oluşturulamadı."));
    } finally {
      setLabelLoading(false);
    }
  };

  const visiblePreviewRows = preview
    ? [...preview.rows]
        .sort((a, b) => attentionRank(a) - attentionRank(b))
        .slice(0, PREVIEW_DISPLAY_LIMIT)
    : [];

  return (
    <div className="space-y-4">
      <div
        className="border-b pb-3"
        style={{ borderColor: "var(--farabi-border)" }}
      >
        <h1 className="text-xl font-bold font-editorial tracking-tight">
          Veri Aktarımı ve Etiketler
        </h1>
        <p
          className="text-sm mt-0.5"
          style={{ color: "var(--farabi-text-muted)" }}
        >
          MEB 6 sütunlu Excel aktarımı ve A4 barkod/sırt etiketi PDF üretimi.
        </p>
      </div>

      {/* Section 1: MEB 6-Column Excel Import */}
      <section
        aria-label="MEB 6 Sütun Excel İçe Aktarım"
        className="farabi-sheet p-4 space-y-3.5"
      >
        <div>
          <h2 className="text-base font-bold">
            1. MEB 6 Sütunlu Excel İçe Aktarım
          </h2>
          <p
            className="text-xs mt-1"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            Beklenen başlıklar: <strong>Demirbaş No</strong>,{" "}
            <strong>ISBN</strong>, <strong>Eser Adı</strong>,{" "}
            <strong>Yazar</strong>, <strong>Yayınevi</strong>,{" "}
            <strong>Yayın Yılı</strong> (en fazla 5 MB, 2.000 satır). Okulun kendi
            listesi de olur: “Kitabın Adı”, “Yazarı”, “Basım Tarihi”, “Kitabın
            Sayısı” gibi başlıklar tanınır; eser adı ve yazar sütunu yeterlidir.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="meb-excel-file"
              className="block text-xs font-semibold mb-1"
            >
              Excel Dosyası (.xlsx)
            </label>
            <input
              id="meb-excel-file"
              data-testid="meb-file-input"
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={handleFileChange}
              className="farabi-input w-full px-2 py-1.5 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="meb-target-unit"
              className="block text-xs font-semibold mb-1"
            >
              Hedef Birim
            </label>
            <select
              id="meb-target-unit"
              data-testid="meb-unit-select"
              value={selectedImportUnitId}
              onChange={(e) => setSelectedImportUnitId(e.target.value)}
              className="farabi-input w-full px-3 py-1.5 text-sm"
            >
              {units.length === 0 ? (
                <option value="">Aktif birim bulunamadı</option>
              ) : (
                units.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.name}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        <fieldset className="space-y-2" disabled={previewLoading || commitLoading}>
          <legend className="text-xs font-semibold mb-1">İçe Aktarım Türü</legend>
          {IMPORT_MODES.map(({ value, label, hint }) => (
            <label key={value} className="flex items-start gap-2 text-sm cursor-pointer">
              <input
                type="radio"
                name="meb-import-mode"
                value={value}
                data-testid={`meb-mode-${value}`}
                checked={importMode === value}
                onChange={() => handleModeChange(value)}
                className="mt-1"
              />
              <span>
                <span className="font-semibold">{label}</span>
                <span
                  className="block text-xs"
                  style={{ color: "var(--farabi-text-muted)" }}
                >
                  {hint}
                </span>
              </span>
            </label>
          ))}
        </fieldset>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="meb-preview-btn"
            onClick={handlePreview}
            disabled={previewLoading || !selectedFile}
            className="farabi-btn-primary px-4 py-1.5 text-sm"
          >
            {previewLoading ? "Önizleniyor..." : "Önizle"}
          </button>

          {preview && preview.validRows > 0 && (
            <button
              type="button"
              data-testid="meb-commit-btn"
              onClick={handleCommit}
              disabled={commitLoading || !selectedImportUnitId}
              className="farabi-btn-teal px-4 py-1.5 text-sm tabular-nums"
            >
              {commitLoading
                ? "Aktarılıyor..."
                : updatesOnly
                  ? `Mevcut Eserleri Güncelle (${preview.validRows})`
                  : preview.copiesToAdd === preview.validRows
                    ? `Geçerli Satırları İçe Aktar (${preview.validRows})`
                    : `Geçerli Satırları İçe Aktar (${preview.validRows} satır, ${preview.copiesToAdd} nüsha)`}
            </button>
          )}
        </div>

        {importError && (
          <div
            role="alert"
            data-testid="meb-import-error"
            className="rounded border p-3 text-sm"
            style={{
              backgroundColor: "var(--farabi-danger-soft)",
              borderColor: "var(--farabi-danger)",
              color: "var(--farabi-danger-text)",
            }}
          >
            {importError}
          </div>
        )}

        {commitResult && (
          <div
            role="status"
            data-testid="meb-commit-success"
            className="rounded border p-3 text-sm tabular-nums"
            style={{
              backgroundColor: "var(--farabi-teal-soft)",
              borderColor: "var(--farabi-teal)",
              color: "var(--farabi-teal-text)",
            }}
          >
            {updatesOnly ? (
              <>
                Güncelleme tamamlandı: {commitResult.updatedMaterials ?? 0} eserin
                eksik bilgileri tamamlandı, yeni nüsha eklenmedi (
                {commitResult.reusedMaterials} satır eşleşti,{" "}
                {commitResult.skippedRows} satır eşleşen eser bulunamadığı için
                atlandı).
              </>
            ) : (
              <>
                İçe aktarım tamamlandı: {commitResult.createdCopies} nüsha eklendi (
                {commitResult.createdMaterials} yeni eser,{" "}
                {commitResult.reusedMaterials} mevcut eser eşleşti,{" "}
                {commitResult.skippedRows} satır atlandı).
              </>
            )}{" "}
            ISBN&apos;si olan kapaksız kitapların kapakları, sunucu internete
            bağlıysa arka planda aranır.
          </div>
        )}

        {preview && (
          <div className="space-y-3" data-testid="meb-preview-summary">
            <div className="flex flex-wrap gap-2 text-xs font-bold tabular-nums">
              <span
                className="rounded border px-2.5 py-1"
                style={{
                  backgroundColor: "var(--farabi-teal-soft)",
                  borderColor: "var(--farabi-teal)",
                  color: "var(--farabi-teal-text)",
                }}
                data-testid="meb-valid-count"
              >
                {updatesOnly ? "Eşleşen" : "Geçerli"}: {preview.validRows}
              </span>
              {preview.incompleteRows > 0 && (
                <span
                  className="rounded border px-2.5 py-1"
                  style={{
                    backgroundColor: "var(--farabi-gold-soft)",
                    borderColor: "var(--farabi-gold)",
                    color: "var(--farabi-gold-text)",
                  }}
                  data-testid="meb-incomplete-count"
                >
                  Eksik bilgili: {preview.incompleteRows}
                </span>
              )}
              <span
                className="rounded border px-2.5 py-1"
                style={{
                  backgroundColor: "var(--farabi-gold-soft)",
                  borderColor: "var(--farabi-gold)",
                  color: "var(--farabi-gold-text)",
                }}
                data-testid="meb-warning-count"
              >
                {updatesOnly ? "Eşleşmeyen" : "Uyarı"}: {preview.warningRows}
              </span>
              <span
                className="rounded border px-2.5 py-1"
                style={{
                  backgroundColor: "var(--farabi-danger-soft)",
                  borderColor: "var(--farabi-danger)",
                  color: "var(--farabi-danger-text)",
                }}
                data-testid="meb-error-count"
              >
                Hatalı: {preview.errorRows}
              </span>
            </div>

            <p
              className="text-xs"
              style={{ color: "var(--farabi-text-muted)" }}
              data-testid="meb-columns"
            >
              Tanınan sütunlar:{" "}
              {preview.columns
                .flatMap(({ header, key }) =>
                  key ? [`${header} → ${MEB_COLUMN_LABELS_TR[key]}`] : [],
                )
                .join(", ")}
              .
              {preview.columns.some(({ key }) => key === null) && (
                <>
                  {" "}
                  Kullanılmayan sütunlar:{" "}
                  {preview.columns
                    .flatMap(({ header, key }) => (key ? [] : [header]))
                    .join(", ")}
                  .
                </>
              )}
            </p>

            {!updatesOnly && preview.errorRows + preview.incompleteRows > 0 && (
              <p className="text-sm" data-testid="meb-attention-note">
                Dikkat isteyen satırlar en üstte. <strong>Hatalı</strong> satırlar
                aktarılmaz. <strong>Eksik bilgili</strong> satırlar aktarılır;
                listeyi sonradan düzeltip “Yalnızca mevcut eserleri güncelle”
                seçeneğiyle yeniden yüklerseniz eksikler tamamlanır.
              </p>
            )}

            {preview.existingTitleBlankAssetRows > 0 && (
              <p
                role="alert"
                data-testid="meb-existing-title-warning"
                className="rounded border p-3 text-sm tabular-nums"
                style={{
                  backgroundColor: "var(--farabi-gold-soft)",
                  borderColor: "var(--farabi-gold)",
                  color: "var(--farabi-gold-text)",
                }}
              >
                Demirbaş numarası boş olan{" "}
                <strong>{preview.existingTitleBlankAssetRows} satır</strong>, okulunuzda
                zaten kayıtlı eserlerle eşleşiyor. İçe aktarırsanız bu eserlere yeni nüsha
                eklenir. Yeni nüsha gelmediyse yukarıdan “Yalnızca mevcut
                eserleri güncelle” seçeneğini kullanın.
              </p>
            )}

            {preview.rows.length > PREVIEW_DISPLAY_LIMIT && (
              <p
                className="text-xs tabular-nums"
                style={{ color: "var(--farabi-text-muted)" }}
              >
                İlk {PREVIEW_DISPLAY_LIMIT} satır gösteriliyor (toplam{" "}
                {preview.rows.length} satır). İçe aktarım tüm geçerli satırları
                kapsar.
              </p>
            )}

            <div
              className="overflow-x-auto rounded border"
              style={{ borderColor: "var(--farabi-border)" }}
            >
              <table
                data-testid="meb-preview-table"
                className="w-full text-left text-xs border-collapse"
              >
                <thead>
                  <tr
                    className="border-b uppercase tracking-wider"
                    style={{
                      backgroundColor: "var(--farabi-surface-subtle)",
                      borderColor: "var(--farabi-border)",
                      color: "var(--farabi-text-muted)",
                    }}
                  >
                    <th className="px-2.5 py-2 font-bold">Satır</th>
                    <th className="px-2.5 py-2 font-bold">Durum</th>
                    <th className="px-2.5 py-2 font-bold">Demirbaş No</th>
                    <th className="px-2.5 py-2 font-bold">ISBN</th>
                    <th className="px-2.5 py-2 font-bold">Eser Adı</th>
                    <th className="px-2.5 py-2 font-bold">Yazar</th>
                    {!updatesOnly && <th className="px-2.5 py-2 font-bold">Nüsha</th>}
                    <th className="px-2.5 py-2 font-bold">Açıklama</th>
                  </tr>
                </thead>
                <tbody>
                  {visiblePreviewRows.map((row) => (
                    <tr
                      key={row.rowNumber}
                      className="border-t"
                      style={{
                        backgroundColor: "var(--farabi-surface)",
                        borderColor: "var(--farabi-border)",
                      }}
                    >
                      <td className="px-2.5 py-1.5 font-mono tabular-nums">
                        {row.rowNumber}
                      </td>
                      <td
                        className="px-2.5 py-1.5 font-semibold"
                        style={{
                          color:
                            row.status === "error"
                              ? "var(--farabi-danger-text)"
                              : row.status === "warning" || row.isIncomplete
                                ? "var(--farabi-gold-text)"
                                : "var(--farabi-teal-text)",
                        }}
                      >
                        {row.status === "valid"
                          ? row.isIncomplete
                            ? "Eksik bilgili"
                            : "Geçerli"
                          : row.status === "warning"
                            ? updatesOnly
                              ? "Eşleşmedi"
                              : "Uyarı"
                            : "Hatalı"}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono tabular-nums">
                        {row.assetNumber ?? (updatesOnly ? "—" : "Otomatik")}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono tabular-nums">
                        {row.isbn ?? "—"}
                      </td>
                      <td className="px-2.5 py-1.5">{row.title || "—"}</td>
                      <td className="px-2.5 py-1.5">{row.author || "—"}</td>
                      {!updatesOnly && (
                        <td className="px-2.5 py-1.5 tabular-nums">
                          {row.status === "valid" ? row.copyCount : "—"}
                        </td>
                      )}
                      <td
                        className="px-2.5 py-1.5"
                        style={{ color: "var(--farabi-text-muted)" }}
                      >
                        {row.messages.join(" ") || "Sorun yok"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Section 2: MEB Inventory Export */}
      <section
        aria-label="MEB Envanter Dışa Aktarım"
        className="farabi-sheet p-4 space-y-3"
      >
        <div>
          <h2 className="text-base font-bold">
            2. MEB Envanter Dışa Aktarım
          </h2>
          <p
            className="text-xs mt-1"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            Okuldaki tüm aktif nüshaları MEB 6 sütunlu Excel (.xlsx) dosyası
            olarak dışa aktarın.
          </p>
        </div>

        <button
          type="button"
          data-testid="meb-export-btn"
          onClick={handleExport}
          disabled={exportLoading}
          className="farabi-btn-primary px-4 py-1.5 text-sm"
        >
          {exportLoading ? "Hazırlanıyor..." : "MEB Excel İndir (.xlsx)"}
        </button>

        {exportSuccess && (
          <div
            role="status"
            className="rounded border p-2.5 text-xs"
            style={{
              backgroundColor: "var(--farabi-teal-soft)",
              borderColor: "var(--farabi-teal)",
              color: "var(--farabi-teal-text)",
            }}
          >
            {exportSuccess}
          </div>
        )}

        {exportError && (
          <div
            role="alert"
            className="rounded border p-2.5 text-xs"
            style={{
              backgroundColor: "var(--farabi-danger-soft)",
              borderColor: "var(--farabi-danger)",
              color: "var(--farabi-danger-text)",
            }}
          >
            {exportError}
          </div>
        )}
      </section>

      {/* Section 3: Printable Barcode & Spine Labels PDF */}
      <section
        aria-label="Barkod ve Sırt Etiketi PDF"
        className="farabi-sheet p-4 space-y-3.5"
      >
        <div>
          <h2 className="text-base font-bold">
            3. Barkod ve Sırt Etiketi PDF
          </h2>
          <p
            className="text-xs mt-1"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            Code 128 barkodlu A4 etiket sayfası oluşturun (PDF başına en fazla
            200 aktif nüsha).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="label-unit-filter"
              className="block text-xs font-semibold mb-1"
            >
              Birim Filtresi
            </label>
            <select
              id="label-unit-filter"
              data-testid="labels-unit-select"
              value={labelUnitId}
              onChange={(e) => setLabelUnitId(e.target.value)}
              className="farabi-input w-full px-3 py-1.5 text-sm"
            >
              <option value="">Tüm Aktif Nüshalar (ilk 200)</option>
              {units.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="label-layout-select"
              className="block text-xs font-semibold mb-1"
            >
              Sayfa Düzeni
            </label>
            <select
              id="label-layout-select"
              data-testid="labels-layout-select"
              value={labelLayout}
              onChange={(e) =>
                setLabelLayout(e.target.value as LabelPdfLayout)
              }
              className="farabi-input w-full px-3 py-1.5 text-sm"
            >
              {LABEL_PDF_LAYOUTS.map((layout) => (
                <option key={layout} value={layout}>
                  {LABEL_PDF_LAYOUT_LABELS_TR[layout]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            data-testid="labels-spine-checkbox"
            checked={includeSpineLabel}
            onChange={(e) => setIncludeSpineLabel(e.target.checked)}
          />
          <span>Dewey ve yazar kodu sırt etiketini dahil et</span>
        </label>

        <div>
          <button
            type="button"
            data-testid="labels-pdf-btn"
            onClick={handleGenerateLabels}
            disabled={labelLoading}
            className="farabi-btn-primary px-4 py-1.5 text-sm"
          >
            {labelLoading ? "PDF Üretiliyor..." : "Etiket PDF Oluştur"}
          </button>
        </div>

        {labelSuccess && (
          <div
            role="status"
            className="rounded border p-2.5 text-xs"
            style={{
              backgroundColor: "var(--farabi-teal-soft)",
              borderColor: "var(--farabi-teal)",
              color: "var(--farabi-teal-text)",
            }}
          >
            {labelSuccess}
          </div>
        )}

        {labelError && (
          <div
            role="alert"
            className="rounded border p-2.5 text-xs"
            style={{
              backgroundColor: "var(--farabi-danger-soft)",
              borderColor: "var(--farabi-danger)",
              color: "var(--farabi-danger-text)",
            }}
          >
            {labelError}
          </div>
        )}
      </section>
    </div>
  );
}
