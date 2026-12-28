import { useRef, useState, type FormEvent, type RefObject } from "react";
import {
  COPY_CONDITION_LABELS_TR,
  COPY_LOAN_STATUS_LABELS_TR,
  DAMAGE_NOTE_MAX_LENGTH,
  DAMAGE_NOTE_MIN_LENGTH,
  DAMAGE_REPORT_INITIAL_STATUSES,
  DAMAGE_REPORT_STATUS_LABELS_TR,
  DAMAGE_SEVERITIES,
  DAMAGE_SEVERITY_LABELS_TR,
  DAMAGE_TYPES,
  DAMAGE_TYPE_LABELS_TR,
  containsPersonalNumber,
  type DamageReportDto,
  type DamageReportInitialStatus,
  type DamageReportMutationResponse,
  type DamageReportStatus,
  type DamageSeverity,
  type DamageType,
} from "@farabi/shared";
import { formatApiError } from "../lib/api-client";
import {
  createDamageReport,
  updateDamageReport,
} from "../lib/damage-reports-client";
import { formatDateTimeTr } from "../lib/date-format";
import { ModalDialog } from "./ModalDialog";

// ============================================================================
// Create Damage Report Dialog
// ============================================================================

export interface CreateDamageCopyPreset {
  copyId: string;
  assetNumber: string;
  materialTitle: string;
}

interface CreateDamageReportDialogProps {
  presetCopy?: CreateDamageCopyPreset;
  returnFocusRef?: RefObject<HTMLElement | null>;
  onCancel: () => void;
  onCreated: (result: DamageReportMutationResponse) => void;
}

export function CreateDamageReportDialog({
  presetCopy,
  returnFocusRef,
  onCancel,
  onCreated,
}: CreateDamageReportDialogProps) {
  const [assetNumber, setAssetNumber] = useState(presetCopy?.assetNumber ?? "");
  const [severity, setSeverity] = useState<DamageSeverity>("moderate");
  const [damageType, setDamageType] = useState<DamageType>("spine_binding");
  const [initialStatus, setInitialStatus] =
    useState<DamageReportInitialStatus>("open");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    assetNumber?: string;
    description?: string;
  }>({});

  const assetInputRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors: { assetNumber?: string; description?: string } = {};

    const trimmedAsset = assetNumber.trim().toUpperCase();
    if (!presetCopy && trimmedAsset.length === 0) {
      nextErrors.assetNumber = "Demirbaş numarası zorunludur.";
    }

    const trimmedDescription = description.trim();
    if (trimmedDescription.length < DAMAGE_NOTE_MIN_LENGTH) {
      nextErrors.description = `Hasar açıklaması en az ${DAMAGE_NOTE_MIN_LENGTH} karakter olmalıdır.`;
    } else if (containsPersonalNumber(trimmedDescription)) {
      nextErrors.description =
        "Hasar açıklamasına T.C. kimlik numarası veya telefon numarası yazılamaz.";
    }

    if (nextErrors.assetNumber || nextErrors.description) {
      setFieldErrors(nextErrors);
      if (nextErrors.assetNumber) {
        assetInputRef.current?.focus();
      } else {
        descriptionRef.current?.focus();
      }
      return;
    }

    setFieldErrors({});
    setError(null);
    setSaving(true);
    try {
      const result = await createDamageReport({
        ...(presetCopy
          ? { copyId: presetCopy.copyId }
          : { assetNumber: trimmedAsset }),
        severity,
        damageType,
        initialStatus,
        description: trimmedDescription,
      });
      onCreated(result);
    } catch (err) {
      setError(formatApiError(err, "Hasar kaydı oluşturulamadı."));
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      labelledBy="damage-create-title"
      onClose={onCancel}
      busy={saving}
      returnFocusRef={returnFocusRef}
      testId="damage-create-dialog"
      className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-md border p-5 space-y-4"
    >
      <div className="space-y-1">
        <h2
          id="damage-create-title"
          className="text-base font-bold font-editorial"
        >
          Yeni Hasar Kaydı Oluştur
        </h2>
        <p className="text-xs" style={{ color: "var(--farabi-text-muted)" }}>
          Hasarlı veya onarım gereken nüsha ödünç verilebilir stoktan ve Kiosk
          müsaitlik sayımından otomatik olarak çıkarılır.
        </p>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-3.5">
        {presetCopy ? (
          <div
            className="rounded border px-3 py-2.5 text-sm"
            style={{
              backgroundColor: "var(--farabi-surface-subtle)",
              borderColor: "var(--farabi-border)",
            }}
          >
            <p className="font-semibold">{presetCopy.materialTitle}</p>
            <p
              className="text-xs font-mono tabular-nums mt-0.5"
              style={{ color: "var(--farabi-text-muted)" }}
            >
              Demirbaş: {presetCopy.assetNumber}
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            <label
              htmlFor="damage-create-asset-input"
              className="block text-sm font-semibold"
            >
              Demirbaş Numarası *
            </label>
            <input
              ref={assetInputRef}
              id="damage-create-asset-input"
              data-testid="damage-create-asset-input"
              type="text"
              required
              value={assetNumber}
              disabled={saving}
              aria-invalid={fieldErrors.assetNumber ? "true" : "false"}
              aria-describedby={
                fieldErrors.assetNumber
                  ? "damage-create-asset-error"
                  : "damage-create-asset-hint"
              }
              onChange={(e) => {
                setAssetNumber(e.target.value);
                if (fieldErrors.assetNumber) {
                  setFieldErrors((prev) => ({ ...prev, assetNumber: undefined }));
                }
              }}
              placeholder="Örn. FRB-000001"
              className="farabi-input w-full rounded px-3 py-1.5 text-sm font-mono tabular-nums"
            />
            {fieldErrors.assetNumber ? (
              <p
                id="damage-create-asset-error"
                role="alert"
                className="text-xs font-semibold"
                style={{ color: "var(--farabi-danger-text)" }}
              >
                {fieldErrors.assetNumber}
              </p>
            ) : (
              <p
                id="damage-create-asset-hint"
                className="text-xs"
                style={{ color: "var(--farabi-text-muted)" }}
              >
                Fiziksel kitabın üzerindeki demirbaş barkodunu girin.
              </p>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label
              htmlFor="damage-create-severity"
              className="block text-xs font-semibold"
            >
              Hasar Derecesi *
            </label>
            <select
              id="damage-create-severity"
              data-testid="damage-create-severity"
              value={severity}
              disabled={saving}
              onChange={(e) => setSeverity(e.target.value as DamageSeverity)}
              className="farabi-input w-full rounded px-2.5 py-1.5 text-sm"
            >
              {DAMAGE_SEVERITIES.map((item) => (
                <option key={item} value={item}>
                  {DAMAGE_SEVERITY_LABELS_TR[item]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="damage-create-type"
              className="block text-xs font-semibold"
            >
              Hasar Türü *
            </label>
            <select
              id="damage-create-type"
              data-testid="damage-create-type"
              value={damageType}
              disabled={saving}
              onChange={(e) => setDamageType(e.target.value as DamageType)}
              className="farabi-input w-full rounded px-2.5 py-1.5 text-sm"
            >
              {DAMAGE_TYPES.map((item) => (
                <option key={item} value={item}>
                  {DAMAGE_TYPE_LABELS_TR[item]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="damage-create-status"
              className="block text-xs font-semibold"
            >
              İlk Durum *
            </label>
            <select
              id="damage-create-status"
              data-testid="damage-create-status"
              value={initialStatus}
              disabled={saving}
              onChange={(e) =>
                setInitialStatus(e.target.value as DamageReportInitialStatus)
              }
              className="farabi-input w-full rounded px-2.5 py-1.5 text-sm"
            >
              {DAMAGE_REPORT_INITIAL_STATUSES.map((item) => (
                <option key={item} value={item}>
                  {item === "open" ? "Açık (Hasarlı)" : "Onarımda"}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="damage-create-description"
            className="block text-sm font-semibold"
          >
            Hasar Açıklaması *
          </label>
          <textarea
            ref={descriptionRef}
            id="damage-create-description"
            data-testid="damage-create-description"
            rows={3}
            required
            maxLength={DAMAGE_NOTE_MAX_LENGTH}
            value={description}
            disabled={saving}
            aria-invalid={fieldErrors.description ? "true" : "false"}
            aria-describedby={
              fieldErrors.description
                ? "damage-create-description-error"
                : "damage-create-description-hint"
            }
            onChange={(e) => {
              setDescription(e.target.value);
              if (fieldErrors.description) {
                setFieldErrors((prev) => ({ ...prev, description: undefined }));
              }
            }}
            placeholder="Örn. 42-48. sayfalar ciltten ayrılmış, sırt kısmı yapıştırılmalı."
            className="farabi-input w-full rounded px-3 py-1.5 text-sm"
          />
          {fieldErrors.description ? (
            <p
              id="damage-create-description-error"
              role="alert"
              className="text-xs font-semibold"
              style={{ color: "var(--farabi-danger-text)" }}
            >
              {fieldErrors.description}
            </p>
          ) : (
            <p
              id="damage-create-description-hint"
              className="text-xs"
              style={{ color: "var(--farabi-text-muted)" }}
            >
              Kişisel bilgi (öğrenci adı, telefon, T.C. kimlik no) yazmayınız.
            </p>
          )}
        </div>

        {error && (
          <div
            role="alert"
            data-testid="damage-create-error"
            className="rounded border p-2.5 text-sm"
            style={{
              backgroundColor: "var(--farabi-danger-soft)",
              borderColor: "var(--farabi-danger)",
              color: "var(--farabi-danger-text)",
            }}
          >
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="farabi-btn-secondary rounded px-3 py-1.5 text-sm font-semibold cursor-pointer"
          >
            Vazgeç
          </button>
          <button
            type="submit"
            disabled={saving}
            data-testid="damage-create-submit"
            className="farabi-btn-primary rounded px-4 py-1.5 text-sm font-bold cursor-pointer"
          >
            {saving ? "Kaydediliyor..." : "Hasar Kaydı Aç"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}

// ============================================================================
// Resolve / Update Damage Report Dialog
// ============================================================================

interface ResolveDamageReportDialogProps {
  report: DamageReportDto;
  returnFocusRef?: RefObject<HTMLElement | null>;
  onCancel: () => void;
  onUpdated: (result: DamageReportMutationResponse) => void;
}

export function ResolveDamageReportDialog({
  report,
  returnFocusRef,
  onCancel,
  onUpdated,
}: ResolveDamageReportDialogProps) {
  const defaultTargetStatus: DamageReportStatus =
    report.status === "open" ? "under_repair" : "repaired";

  const [targetStatus, setTargetStatus] =
    useState<DamageReportStatus>(defaultTargetStatus);
  const [resolutionNotes, setResolutionNotes] = useState(
    report.resolutionNotes ?? "",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const noteInputRef = useRef<HTMLTextAreaElement>(null);

  const isClosing =
    targetStatus === "repaired" || targetStatus === "withdrawn";

  const statusOptions: ReadonlyArray<{
    value: DamageReportStatus;
    label: string;
    detail: string;
  }> = [
    ...(report.status === "open"
      ? [
          {
            value: "under_repair" as const,
            label: "Onarıma Al",
            detail:
              "Nüsha kondisyonu 'Onarımda' olur ve ödünç verilemez durumda kalır.",
          },
        ]
      : [
          {
            value: "open" as const,
            label: "Açık (Hasarlı) Duruma Döndür",
            detail: "Nüsha kondisyonu yeniden 'Hasarlı' olarak işaretlenir.",
          },
        ]),
    {
      value: "repaired",
      label: "Onarıldı — Kullanıma Al",
      detail:
        "Nüsha 'İyi' kondisyona döner; bekleyen rezervasyon varsa sıradaki öğrenciye ayrılır, yoksa rafa hazır olur.",
    },
    {
      value: "withdrawn",
      label: "Ayıkla — Kullanım Dışı Bırak",
      detail:
        "Nüsha 'Ayıklanmış' statüsüne alınır, ödünç ve Kiosk görünürlüğünden kalıcı olarak çıkarılır (geçmiş korunur).",
    },
  ];

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedNotes = resolutionNotes.trim();

    if (isClosing && trimmedNotes.length < DAMAGE_NOTE_MIN_LENGTH) {
      setNoteError(
        `Kaydı kapatırken en az ${DAMAGE_NOTE_MIN_LENGTH} karakterlik işlem/çözüm notu yazılmalıdır.`,
      );
      noteInputRef.current?.focus();
      return;
    }
    if (trimmedNotes.length > 0 && trimmedNotes.length < DAMAGE_NOTE_MIN_LENGTH) {
      setNoteError(
        `Not en az ${DAMAGE_NOTE_MIN_LENGTH} karakter olmalıdır.`,
      );
      noteInputRef.current?.focus();
      return;
    }
    if (trimmedNotes.length > 0 && containsPersonalNumber(trimmedNotes)) {
      setNoteError(
        "İşlem notuna T.C. kimlik numarası veya telefon numarası yazılamaz.",
      );
      noteInputRef.current?.focus();
      return;
    }

    setNoteError(null);
    setError(null);
    setSaving(true);
    try {
      const result = await updateDamageReport(report.id, {
        status: targetStatus,
        ...(trimmedNotes.length > 0 ? { resolutionNotes: trimmedNotes } : {}),
      });
      onUpdated(result);
    } catch (err) {
      setError(formatApiError(err, "Hasar kaydı güncellenemedi."));
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      labelledBy="damage-resolve-title"
      onClose={onCancel}
      busy={saving}
      returnFocusRef={returnFocusRef}
      testId="damage-resolve-dialog"
      className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-md border p-5 space-y-4"
    >
      <div className="space-y-1">
        <h2
          id="damage-resolve-title"
          className="text-base font-bold font-editorial"
        >
          Hasar Kaydını Güncelle / Çözümle
        </h2>
        <p className="text-xs" style={{ color: "var(--farabi-text-muted)" }}>
          Seçilen karar, nüsha durumunu tek işlemde günceller ve işlem geçmişine
          kaydedilir.
        </p>
      </div>

      <div
        className="rounded border px-3 py-2.5 text-sm space-y-1"
        style={{
          backgroundColor: "var(--farabi-surface-subtle)",
          borderColor: "var(--farabi-border)",
        }}
      >
        <p className="font-semibold">
          {report.materialTitle}{" "}
          <span className="font-mono text-xs tabular-nums">
            ({report.assetNumber})
          </span>
        </p>
        <p className="text-xs" style={{ color: "var(--farabi-text-muted)" }}>
          Mevcut Durum: {DAMAGE_REPORT_STATUS_LABELS_TR[report.status]} ·{" "}
          {DAMAGE_SEVERITY_LABELS_TR[report.severity]} ·{" "}
          {DAMAGE_TYPE_LABELS_TR[report.damageType]}
        </p>
        <p className="text-xs">{report.description}</p>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-3.5">
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Uygulanacak İşlem *</legend>
          <div className="space-y-2">
            {statusOptions.map((option) => {
              const checked = targetStatus === option.value;
              return (
                <label
                  key={option.value}
                  className="flex items-start gap-2.5 rounded border p-2.5 cursor-pointer"
                  style={
                    checked
                      ? {
                          backgroundColor:
                            option.value === "withdrawn"
                              ? "var(--farabi-danger-soft)"
                              : option.value === "repaired"
                                ? "var(--farabi-teal-soft)"
                                : "var(--farabi-primary-soft)",
                          borderColor:
                            option.value === "withdrawn"
                              ? "var(--farabi-danger)"
                              : option.value === "repaired"
                                ? "var(--farabi-teal)"
                                : "var(--farabi-primary)",
                        }
                      : {
                          backgroundColor: "var(--farabi-surface)",
                          borderColor: "var(--farabi-border)",
                        }
                  }
                >
                  <input
                    type="radio"
                    name="damage-target-status"
                    value={option.value}
                    checked={checked}
                    disabled={saving}
                    data-testid={`damage-resolve-option-${option.value}`}
                    onChange={() => {
                      setTargetStatus(option.value);
                      setNoteError(null);
                    }}
                    className="mt-1 shrink-0"
                  />
                  <span className="text-sm space-y-0.5">
                    <span className="block font-semibold">{option.label}</span>
                    <span
                      className="block text-xs"
                      style={{ color: "var(--farabi-text-muted)" }}
                    >
                      {option.detail}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="space-y-1">
          <label
            htmlFor="damage-resolve-notes"
            className="block text-sm font-semibold"
          >
            {isClosing ? "Çözüm / Karar Notu *" : "Onarım Notu (İsteğe bağlı)"}
          </label>
          <textarea
            ref={noteInputRef}
            id="damage-resolve-notes"
            data-testid="damage-resolve-notes"
            rows={3}
            maxLength={DAMAGE_NOTE_MAX_LENGTH}
            value={resolutionNotes}
            disabled={saving}
            aria-invalid={noteError ? "true" : "false"}
            aria-describedby={
              noteError ? "damage-resolve-notes-error" : "damage-resolve-notes-hint"
            }
            onChange={(e) => {
              setResolutionNotes(e.target.value);
              if (noteError) setNoteError(null);
            }}
            placeholder={
              targetStatus === "withdrawn"
                ? "Örn. Sıvı hasarı nedeniyle okunamaz durumda, demirbaştan ayıklandı."
                : targetStatus === "repaired"
                  ? "Örn. Sırt ciltlemesi tamamlandı, rafa iade edildi."
                  : "Örn. Cilt onarımı için ayrıldı."
            }
            className="farabi-input w-full rounded px-3 py-1.5 text-sm"
          />
          {noteError ? (
            <p
              id="damage-resolve-notes-error"
              role="alert"
              className="text-xs font-semibold"
              style={{ color: "var(--farabi-danger-text)" }}
            >
              {noteError}
            </p>
          ) : (
            <p
              id="damage-resolve-notes-hint"
              className="text-xs"
              style={{ color: "var(--farabi-text-muted)" }}
            >
              Yıl sonu tutanaklarında görünür. Kişisel bilgi (ad, telefon, T.C.
              kimlik no) yazmayınız.
            </p>
          )}
        </div>

        {error && (
          <div
            role="alert"
            data-testid="damage-resolve-error"
            className="rounded border p-2.5 text-sm"
            style={{
              backgroundColor: "var(--farabi-danger-soft)",
              borderColor: "var(--farabi-danger)",
              color: "var(--farabi-danger-text)",
            }}
          >
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="farabi-btn-secondary rounded px-3 py-1.5 text-sm font-semibold cursor-pointer"
          >
            Vazgeç
          </button>
          <button
            type="submit"
            disabled={saving}
            data-testid="damage-resolve-submit"
            className={
              targetStatus === "withdrawn"
                ? "farabi-btn-danger-solid rounded px-4 py-1.5 text-sm font-bold cursor-pointer"
                : targetStatus === "repaired"
                  ? "farabi-btn-teal rounded px-4 py-1.5 text-sm font-bold cursor-pointer"
                  : "farabi-btn-primary rounded px-4 py-1.5 text-sm font-bold cursor-pointer"
            }
          >
            {saving
              ? "Kaydediliyor..."
              : targetStatus === "withdrawn"
                ? "Ayıkla ve Kapat"
                : targetStatus === "repaired"
                  ? "Onarıldı Olarak Kapat"
                  : "Durumu Güncelle"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}

// ============================================================================
// Damage Report Detail Dialog (Read-only inspection)
// ============================================================================

interface DamageReportDetailDialogProps {
  report: DamageReportDto;
  onClose: () => void;
  onRequestResolve?: () => void;
}

export function DamageReportDetailDialog({
  report,
  onClose,
  onRequestResolve,
}: DamageReportDetailDialogProps) {
  const isOpen = report.status === "open" || report.status === "under_repair";

  return (
    <ModalDialog
      labelledBy="damage-detail-title"
      onClose={onClose}
      closeOnBackdropClick
      testId="damage-detail-dialog"
      className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-md border p-5 space-y-4"
    >
      <div className="space-y-1">
        <h2
          id="damage-detail-title"
          className="text-base font-bold font-editorial"
        >
          Hasar Kaydı Ayrıntısı
        </h2>
        <p className="text-xs" style={{ color: "var(--farabi-text-muted)" }}>
          {report.materialTitle} ·{" "}
          <span className="font-mono tabular-nums">{report.assetNumber}</span>
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-3 text-xs border-y py-3" style={{ borderColor: "var(--farabi-border)" }}>
        <div>
          <dt style={{ color: "var(--farabi-text-muted)" }}>Kayıt Durumu</dt>
          <dd className="font-bold mt-0.5">
            {DAMAGE_REPORT_STATUS_LABELS_TR[report.status]}
          </dd>
        </div>
        <div>
          <dt style={{ color: "var(--farabi-text-muted)" }}>Hasar Derecesi / Türü</dt>
          <dd className="font-semibold mt-0.5">
            {DAMAGE_SEVERITY_LABELS_TR[report.severity]} ·{" "}
            {DAMAGE_TYPE_LABELS_TR[report.damageType]}
          </dd>
        </div>
        <div>
          <dt style={{ color: "var(--farabi-text-muted)" }}>Nüsha Durumu</dt>
          <dd className="font-semibold mt-0.5">
            {COPY_LOAN_STATUS_LABELS_TR[report.copyLoanStatus]} ·{" "}
            {COPY_CONDITION_LABELS_TR[report.copyCondition]}
          </dd>
        </div>
        <div>
          <dt style={{ color: "var(--farabi-text-muted)" }}>Birim / Raf</dt>
          <dd className="font-semibold mt-0.5">
            {report.unitName}
            {report.shelfCode ? ` · ${report.shelfCode}` : ""}
          </dd>
        </div>
        <div>
          <dt style={{ color: "var(--farabi-text-muted)" }}>Bildiren / Tarih</dt>
          <dd className="font-semibold mt-0.5 tabular-nums">
            {report.reportedByName} · {formatDateTimeTr(report.createdAt)}
          </dd>
        </div>
        <div>
          <dt style={{ color: "var(--farabi-text-muted)" }}>Çözümleyen / Tarih</dt>
          <dd className="font-semibold mt-0.5 tabular-nums">
            {report.resolvedAt
              ? `${report.resolvedByName ?? "Görevli"} · ${formatDateTimeTr(report.resolvedAt)}`
              : "Henüz kapatılmadı"}
          </dd>
        </div>
      </dl>

      <div className="space-y-2 text-sm">
        <div>
          <p
            className="text-xs font-bold uppercase tracking-wider mb-1"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            Hasar Açıklaması
          </p>
          <p
            className="rounded border p-2.5 whitespace-pre-wrap"
            style={{
              backgroundColor: "var(--farabi-surface-subtle)",
              borderColor: "var(--farabi-border)",
            }}
          >
            {report.description}
          </p>
        </div>

        {report.resolutionNotes && (
          <div>
            <p
              className="text-xs font-bold uppercase tracking-wider mb-1"
              style={{ color: "var(--farabi-text-muted)" }}
            >
              Çözüm / İşlem Notu
            </p>
            <p
              className="rounded border p-2.5 whitespace-pre-wrap"
              style={{
                backgroundColor: "var(--farabi-surface-subtle)",
                borderColor: "var(--farabi-border)",
              }}
            >
              {report.resolutionNotes}
            </p>
          </div>
        )}
      </div>

      <div className="flex justify-end gap-2 pt-1">
        {isOpen && onRequestResolve && (
          <button
            type="button"
            onClick={onRequestResolve}
            data-testid="damage-detail-resolve-btn"
            className="farabi-btn-primary rounded px-3.5 py-1.5 text-sm font-bold cursor-pointer"
          >
            İşlem Yap / Çözümle
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          data-testid="damage-detail-close"
          className="farabi-btn-secondary rounded px-3.5 py-1.5 text-sm font-semibold cursor-pointer"
        >
          Kapat
        </button>
      </div>
    </ModalDialog>
  );
}
