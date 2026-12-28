import { useState, type FormEvent, type RefObject } from "react";
import type { LibraryUnitDto, ShelfLocationDto } from "@farabi/shared";
import { ModalDialog } from "./ModalDialog";

interface CreateInventorySessionDialogProps {
  units: LibraryUnitDto[];
  shelves: ShelfLocationDto[];
  busy: boolean;
  error: string | null;
  returnFocusRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
  onSubmit: (input: {
    title?: string;
    unitId?: string | null;
    shelfLocationId?: string | null;
  }) => void;
}

export function CreateInventorySessionDialog({
  units,
  shelves,
  busy,
  error,
  returnFocusRef,
  onClose,
  onSubmit,
}: CreateInventorySessionDialogProps) {
  const [title, setTitle] = useState("");
  const [scopeKind, setScopeKind] = useState<"school" | "unit" | "shelf">(
    "school",
  );
  const [unitId, setUnitId] = useState("");
  const [shelfId, setShelfId] = useState("");

  const activeUnits = units.filter((u) => u.isActive);
  const shelfGroups = activeUnits
    .map((unit) => ({
      unit,
      shelves: shelves.filter(
        (s) => s.isActive && s.libraryUnitId === unit.id,
      ),
    }))
    .filter((group) => group.shelves.length > 0);

  const canSubmit =
    !busy &&
    (scopeKind === "school" ||
      (scopeKind === "unit" && Boolean(unitId)) ||
      (scopeKind === "shelf" && Boolean(shelfId)));

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) return;
    onSubmit({
      title: title.trim() || undefined,
      unitId: scopeKind === "unit" ? unitId : null,
      shelfLocationId: scopeKind === "shelf" ? shelfId : null,
    });
  };

  return (
    <ModalDialog
      labelledBy="inv-create-title"
      onClose={onClose}
      busy={busy}
      returnFocusRef={returnFocusRef}
      testId="inventory-create-dialog"
      className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-md border p-5 space-y-4"
    >
      <h2 id="inv-create-title" className="text-base font-bold font-editorial">
        Yeni Envanter Sayımı Başlat
      </h2>

      {error && (
        <div
          role="alert"
          className="rounded border p-3 text-sm font-medium"
          style={{
            backgroundColor: "var(--farabi-danger-soft)",
            borderColor: "var(--farabi-danger)",
            color: "var(--farabi-danger-text)",
          }}
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1">
          <label
            htmlFor="inv-session-title"
            className="block text-sm font-semibold"
          >
            Sayım Başlığı (İsteğe Bağlı)
          </label>
          <input
            id="inv-session-title"
            type="text"
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Örn. 2026 Yıl Sonu Sayımı"
            data-testid="inventory-create-title-input"
            className="farabi-input w-full rounded px-3 py-1.5 text-sm"
          />
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Sayım Kapsamı</legend>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["school", "Tüm Kütüphane"],
                ["unit", "Belirli Birim"],
                ["shelf", "Belirli Raf"],
              ] as const
            ).map(([value, label]) => (
              <label
                key={value}
                className="inline-flex items-center gap-1.5 rounded border px-3 py-1.5 text-sm font-medium cursor-pointer"
                style={{
                  borderColor:
                    scopeKind === value
                      ? "var(--farabi-primary)"
                      : "var(--farabi-border-control)",
                  backgroundColor:
                    scopeKind === value
                      ? "var(--farabi-primary-soft)"
                      : "var(--farabi-surface)",
                  color:
                    scopeKind === value
                      ? "var(--farabi-primary-text)"
                      : "var(--farabi-text)",
                }}
              >
                <input
                  type="radio"
                  name="inv-scope"
                  value={value}
                  checked={scopeKind === value}
                  onChange={() => setScopeKind(value)}
                  data-testid={`inventory-scope-${value}`}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {scopeKind === "unit" && (
          <div className="space-y-1">
            <label
              htmlFor="inv-scope-unit-select"
              className="block text-sm font-semibold"
            >
              Kütüphane Birimi
            </label>
            <select
              id="inv-scope-unit-select"
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
              data-testid="inventory-create-unit-select"
              className="farabi-input w-full rounded px-3 py-1.5 text-sm"
            >
              <option value="">Birim seçin…</option>
              {activeUnits.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {scopeKind === "shelf" && (
          <div className="space-y-1">
            <label
              htmlFor="inv-scope-shelf-select"
              className="block text-sm font-semibold"
            >
              Fiziksel Raf
            </label>
            {shelfGroups.length === 0 ? (
              <p className="text-sm" style={{ color: "var(--farabi-text-muted)" }}>
                Aktif fiziksel raf bulunamadı. Önce Birimler ekranından raf
                oluşturun.
              </p>
            ) : (
              <select
                id="inv-scope-shelf-select"
                value={shelfId}
                onChange={(e) => setShelfId(e.target.value)}
                data-testid="inventory-create-shelf-select"
                className="farabi-input w-full rounded px-3 py-1.5 text-sm"
              >
                <option value="">Raf seçin…</option>
                {shelfGroups.map(({ unit, shelves: unitShelves }) => (
                  <optgroup key={unit.id} label={unit.name}>
                    {unitShelves.map((shelf) => (
                      <option key={shelf.id} value={shelf.id}>
                        {shelf.code}
                        {shelf.label ? ` — ${shelf.label}` : ""}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            )}
          </div>
        )}

        <p className="text-xs" style={{ color: "var(--farabi-text-muted)" }}>
          Sayım oturumu başlatmak kitap kayıtlarını değiştirmez. Oturum
          sırasında fiziksel nüsha barkodlarını hızlıca okutarak farkları
          inceleyebilirsiniz.
        </p>

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="farabi-btn-secondary rounded px-3.5 py-1.5 text-sm font-semibold cursor-pointer"
          >
            Vazgeç
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            data-testid="inventory-create-submit"
            className="farabi-btn-primary rounded px-3.5 py-1.5 text-sm font-bold cursor-pointer"
          >
            {busy ? "Başlatılıyor…" : "Sayımı Başlat"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}

interface CloseInventorySessionDialogProps {
  action: "complete" | "cancel";
  missingCount: number;
  busy: boolean;
  error: string | null;
  returnFocusRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
  onConfirm: () => void;
}

export function CloseInventorySessionDialog({
  action,
  missingCount,
  busy,
  error,
  returnFocusRef,
  onClose,
  onConfirm,
}: CloseInventorySessionDialogProps) {
  const isComplete = action === "complete";
  return (
    <ModalDialog
      labelledBy="inv-close-title"
      onClose={onClose}
      busy={busy}
      returnFocusRef={returnFocusRef}
      testId="inventory-close-dialog"
      className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-md border p-5 space-y-4"
    >
      <h2 id="inv-close-title" className="text-base font-bold font-editorial">
        {isComplete ? "Sayım Oturumunu Kapat" : "Sayım Oturumunu İptal Et"}
      </h2>

      {error && (
        <div
          role="alert"
          className="rounded border p-3 text-sm font-medium"
          style={{
            backgroundColor: "var(--farabi-danger-soft)",
            borderColor: "var(--farabi-danger)",
            color: "var(--farabi-danger-text)",
          }}
        >
          {error}
        </div>
      )}

      <p className="text-sm">
        {isComplete
          ? "Bu işlem sayım özetini dondurur ve oturumu kapatır. Kalan eksik nüshalar dahil hiçbir kitap kaydı otomatik olarak değiştirilmez veya silinmez."
          : "Bu işlem sayım oturumunu iptal edildi olarak kapatır. Hiçbir kitap kaydı otomatik olarak değiştirilmez veya silinmez."}
      </p>

      {isComplete && missingCount > 0 && (
        <p
          className="rounded border p-2.5 text-xs font-semibold"
          style={{
            backgroundColor: "var(--warning-bg)",
            borderColor: "var(--warning-border)",
            color: "var(--warning-fg)",
          }}
        >
          Şu anda okutulmamış {missingCount} nüsha görünüyor. Kayıp işaretleme
          gerekiyorsa oturumu kapatmadan önce “Eksikler” sekmesinden onaylayarak
          yapabilirsiniz.
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          className="farabi-btn-secondary rounded px-3.5 py-1.5 text-sm font-semibold cursor-pointer"
        >
          Vazgeç
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onConfirm}
          data-testid="inventory-close-confirm"
          className={`${isComplete ? "farabi-btn-primary" : "farabi-btn-danger-solid"} rounded px-3.5 py-1.5 text-sm font-bold cursor-pointer`}
        >
          {busy
            ? "İşleniyor…"
            : isComplete
              ? "Sayımı Kapat"
              : "Oturumu İptal Et"}
        </button>
      </div>
    </ModalDialog>
  );
}

export type ReconcileActionKind = "mark_lost" | "move_shelf" | "restore_found";

interface ReconcileConfirmDialogProps {
  kind: ReconcileActionKind;
  count: number;
  shelves: ShelfLocationDto[];
  units: LibraryUnitDto[];
  defaultTargetShelfId: string | null;
  busy: boolean;
  error: string | null;
  returnFocusRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
  onConfirm: (targetShelfId?: string) => void;
}

export function ReconcileConfirmDialog({
  kind,
  count,
  shelves,
  units,
  defaultTargetShelfId,
  busy,
  error,
  returnFocusRef,
  onClose,
  onConfirm,
}: ReconcileConfirmDialogProps) {
  const [targetShelfId, setTargetShelfId] = useState(
    defaultTargetShelfId ?? "",
  );

  const activeUnits = units.filter((u) => u.isActive);
  const shelfGroups = activeUnits
    .map((unit) => ({
      unit,
      shelves: shelves.filter(
        (s) => s.isActive && s.libraryUnitId === unit.id,
      ),
    }))
    .filter((g) => g.shelves.length > 0);

  const title =
    kind === "mark_lost"
      ? "Seçilen Nüshaları Kayıp İşaretle"
      : kind === "move_shelf"
        ? "Seçilen Nüshaları Rafa Taşı"
        : "Bulunan Nüshaları Geri Al";

  const canConfirm =
    !busy && (kind !== "move_shelf" || Boolean(targetShelfId));

  return (
    <ModalDialog
      labelledBy="inv-reconcile-title"
      onClose={onClose}
      busy={busy}
      returnFocusRef={returnFocusRef}
      testId="inventory-reconcile-dialog"
      className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-md border p-5 space-y-4"
    >
      <h2 id="inv-reconcile-title" className="text-base font-bold font-editorial">
        {title}
      </h2>

      {error && (
        <div
          role="alert"
          className="rounded border p-3 text-sm font-medium"
          style={{
            backgroundColor: "var(--farabi-danger-soft)",
            borderColor: "var(--farabi-danger)",
            color: "var(--farabi-danger-text)",
          }}
        >
          {error}
        </div>
      )}

      <p className="text-sm">
        {kind === "mark_lost" &&
          `Seçilen ${count} nüshadan yalnızca müsait ve okutulmamış olanlar “Kayıp” olarak işaretlenecek. Ödünçte veya rezerve nüshalar korunur.`}
        {kind === "move_shelf" &&
          `Seçilen ${count} nüshanın raf ve birim kaydı aşağıda seçilen aktif rafa güncellenecektir. Ödünç durumu değişmez.`}
        {kind === "restore_found" &&
          `Seçilen ${count} nüshadan yalnızca sistemde “Kayıp” görünenler “Müsait” durumuna geri alınacaktır.`}
      </p>

      {kind === "move_shelf" && (
        <div className="space-y-1">
          <label
            htmlFor="inv-reconcile-shelf-select"
            className="block text-sm font-semibold"
          >
            Hedef Raf
          </label>
          <select
            id="inv-reconcile-shelf-select"
            value={targetShelfId}
            onChange={(e) => setTargetShelfId(e.target.value)}
            data-testid="inventory-reconcile-shelf-select"
            className="farabi-input w-full rounded px-3 py-1.5 text-sm"
          >
            <option value="">Raf seçin…</option>
            {shelfGroups.map(({ unit, shelves: unitShelves }) => (
              <optgroup key={unit.id} label={unit.name}>
                {unitShelves.map((shelf) => (
                  <option key={shelf.id} value={shelf.id}>
                    {shelf.code}
                    {shelf.label ? ` — ${shelf.label}` : ""}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          className="farabi-btn-secondary rounded px-3.5 py-1.5 text-sm font-semibold cursor-pointer"
        >
          Vazgeç
        </button>
        <button
          type="button"
          disabled={!canConfirm}
          onClick={() =>
            onConfirm(kind === "move_shelf" ? targetShelfId : undefined)
          }
          data-testid="inventory-reconcile-confirm"
          className={`${kind === "mark_lost" ? "farabi-btn-danger-solid" : "farabi-btn-primary"} rounded px-3.5 py-1.5 text-sm font-bold cursor-pointer`}
        >
          {busy ? "Kaydediliyor…" : "Onayla ve Uygula"}
        </button>
      </div>
    </ModalDialog>
  );
}
