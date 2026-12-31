import { useState, type ReactNode, type RefObject } from "react";
import {
  DOS20_SHELF_PRESETS,
  type LibraryUnitDto,
  type ShelfBulkBlocked,
  type ShelfBulkRequest,
  type ShelfBulkResponse,
  type ShelfLocationDto,
} from "@farabi/shared";
import { formatApiError } from "../lib/api-client";
import { runShelfBulkAction } from "../lib/inventory-client";
import { ModalDialog } from "./ModalDialog";

interface ShelfBulkDialogProps {
  shelves: ShelfLocationDto[];
  /** Gets the focus back when the button that opened the dialog has gone. */
  returnFocusRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  /** The shelves have changed; the message says how. The dialog may stay open. */
  onChanged: (message: string) => void;
}

const alertColors = {
  backgroundColor: "var(--farabi-danger-soft)",
  borderColor: "var(--farabi-danger)",
  color: "var(--farabi-danger-text)",
};
const BUTTON = "rounded px-3.5 py-1.5 text-sm font-bold cursor-pointer";

function useBulkRequest() {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (
    request: ShelfBulkRequest,
    onDone: (result: ShelfBulkResponse) => void,
  ) => {
    setSaving(true);
    setError(null);
    try {
      onDone(await runShelfBulkAction(request));
    } catch (err) {
      setError(formatApiError(err, "Raf işlemi tamamlanamadı."));
    } finally {
      setSaving(false);
    }
  };
  return { saving, error, run };
}

function describeBlocked({ reason, copyCount }: ShelfBulkBlocked): string {
  switch (reason) {
    case "HAS_COPIES":
      return `rafta ${copyCount} nüsha var`;
    case "HAS_ARCHIVED_COPIES":
      return "arşivlenmiş nüshalar bu rafa kayıtlı";
    case "CODE_TAKEN":
      return "hedef birimde aynı kodda bir raf var";
  }
}

function BlockedList({ title, blocked }: { title: string; blocked: ShelfBulkBlocked[] }) {
  return (
    <div className="space-y-1 text-sm">
      <p className="font-semibold">{title}</p>
      <ul
        data-testid="shelf-blocked-list"
        // Scrolls with many shelves, so the keyboard has to reach it.
        tabIndex={0}
        aria-label={title}
        className="max-h-48 overflow-y-auto rounded border px-3 py-2 space-y-1"
        style={{ borderColor: "var(--farabi-border)" }}
      >
        {blocked.map((shelf) => (
          <li key={shelf.id}>
            <span className="font-mono font-bold tabular-nums">{shelf.code}</span>:{" "}
            {describeBlocked(shelf)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <div role="alert" className="rounded border p-2.5 text-sm" style={alertColors}>
      {message}
    </div>
  );
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap justify-end gap-2">{children}</div>;
}

export function DeleteShelvesDialog({
  shelves,
  returnFocusRef,
  onClose,
  onChanged,
  onMoveCopies,
}: ShelfBulkDialogProps & {
  /** Replaces this dialog with the one that empties the shelves that could not be deleted. */
  onMoveCopies: (shelfIds: string[]) => void;
}) {
  // The list behind the dialog changes while the result is shown.
  const [selected] = useState(shelves);
  const [result, setResult] = useState<ShelfBulkResponse | null>(null);
  const { saving, error, run } = useBulkRequest();

  const withBooks: ShelfBulkBlocked[] = selected
    .filter((shelf) => shelf.copyCount > 0)
    .map(({ id, code, copyCount }) => ({ id, code, copyCount, reason: "HAS_COPIES" }));
  const activeIds = new Set(selected.filter((s) => s.isActive).map((s) => s.id));
  const toDeactivate = (result?.blocked ?? [])
    .map((shelf) => shelf.id)
    .filter((id) => activeIds.has(id));

  const handleDelete = () =>
    run({ action: "delete", ids: selected.map((shelf) => shelf.id) }, (done) => {
      onChanged(
        done.blocked.length === 0
          ? `${selected.length} raf silindi.`
          : `${done.deletedIds.length} raf silindi, ${done.blocked.length} raf silinemedi.`,
      );
      if (done.blocked.length === 0) onClose();
      else setResult(done);
    });

  const handleDeactivate = () =>
    run({ action: "deactivate", ids: toDeactivate }, (done) => {
      onChanged(`${done.updatedIds.length} raf pasife alındı.`);
      onClose();
    });

  return (
    <ModalDialog
      labelledBy="shelf-delete-title"
      onClose={onClose}
      busy={saving}
      returnFocusRef={returnFocusRef}
      testId="shelf-delete-dialog"
    >
      <h2 id="shelf-delete-title" className="text-base font-bold font-editorial">
        Rafları Sil
      </h2>

      {result ? (
        <>
          <p role="status" className="text-sm">
            {result.deletedIds.length > 0
              ? `${result.deletedIds.length} raf silindi.`
              : "Hiçbir raf silinmedi."}
          </p>
          <BlockedList title="Silinemeyen raflar" blocked={result.blocked} />
          <p className="text-sm">
            Kitapları başka rafa taşırsanız bu rafları silebilirsiniz.
            {toDeactivate.length > 0 &&
              " Pasife alırsanız nüshalar rafta kalır, ancak rafa yeni nüsha atanamaz ve raf kioskta görünmez."}
          </p>
        </>
      ) : (
        <>
          <p className="text-sm">
            Seçili {selected.length} raf kalıcı olarak silinecek. Üzerinde nüsha
            bulunan raflar silinmez; önce “Başka Rafa Taşı” ile boşaltabilirsiniz.
          </p>
          {withBooks.length > 0 && (
            <BlockedList title="Dolu olduğu için silinmeyecek" blocked={withBooks} />
          )}
        </>
      )}

      {error && <ErrorBox message={error} />}

      <Actions>
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className={`farabi-btn-secondary ${BUTTON}`}
        >
          {result ? "Kapat" : "Vazgeç"}
        </button>
        {result ? (
          <>
            {toDeactivate.length > 0 && (
              <button
                type="button"
                onClick={() => void handleDeactivate()}
                disabled={saving}
                data-testid="shelf-blocked-deactivate"
                className={`farabi-btn-secondary ${BUTTON}`}
              >
                {saving ? "Pasife alınıyor..." : `${toDeactivate.length} Rafı Pasife Al`}
              </button>
            )}
            <button
              type="button"
              onClick={() => onMoveCopies(result.blocked.map((shelf) => shelf.id))}
              disabled={saving}
              data-testid="shelf-blocked-move"
              className={`farabi-btn-primary ${BUTTON}`}
            >
              Başka Rafa Taşı
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => void handleDelete()}
            disabled={saving}
            data-testid="shelf-delete-confirm"
            className={`farabi-btn-danger ${BUTTON}`}
          >
            {saving ? "Siliniyor..." : "Sil"}
          </button>
        )}
      </Actions>
    </ModalDialog>
  );
}

export function MoveCopiesDialog({
  shelves,
  allShelves,
  units,
  returnFocusRef,
  onClose,
  onChanged,
}: ShelfBulkDialogProps & {
  allShelves: ShelfLocationDto[];
  /** The active ones; an inactive unit takes no books. */
  units: LibraryUnitDto[];
}) {
  const [selected] = useState(shelves);
  const [targetId, setTargetId] = useState("");
  const { saving, error, run } = useBulkRequest();

  const selectedIds = new Set(selected.map((shelf) => shelf.id));
  const targets = allShelves.filter(
    (shelf) => shelf.isActive && !selectedIds.has(shelf.id),
  );
  const groups = units
    .map((unit) => ({
      unit,
      shelves: targets.filter((shelf) => shelf.libraryUnitId === unit.id),
    }))
    .filter((group) => group.shelves.length > 0);
  const target = targets.find((shelf) => shelf.id === targetId);
  const changesUnit =
    target && selected.some((shelf) => shelf.libraryUnitId !== target.libraryUnitId);
  const copyCount = selected.reduce((sum, shelf) => sum + shelf.copyCount, 0);

  const handleMove = () => {
    if (!target) return;
    void run(
      { action: "move_copies", ids: selected.map((shelf) => shelf.id), targetShelfId: target.id },
      ({ movedCopyCount }) => {
        onChanged(
          movedCopyCount > 0
            ? `${movedCopyCount} nüsha ${target.code} rafına taşındı.`
            : `Raflarda kitap yoktu. Varsa arşivlenmiş nüshalar ${target.code} rafına geçti.`,
        );
        onClose();
      },
    );
  };

  return (
    <ModalDialog
      labelledBy="shelf-move-title"
      onClose={onClose}
      busy={saving}
      returnFocusRef={returnFocusRef}
      testId="shelf-move-dialog"
    >
      <h2 id="shelf-move-title" className="text-base font-bold font-editorial">
        Başka Rafa Taşı
      </h2>
      <p className="text-sm">
        {copyCount > 0
          ? `Seçili ${selected.length} raftaki ${copyCount} nüsha, ödünçte olanlarla birlikte, seçtiğiniz rafa geçer.`
          : `Seçili ${selected.length} rafta kitap yok. Raflara kayıtlı arşivlenmiş nüsha varsa seçtiğiniz rafa geçer.`}
      </p>

      {groups.length === 0 ? (
        <p className="text-sm font-semibold">
          Taşınabilecek başka aktif raf yok. Önce yeni bir raf ekleyin.
        </p>
      ) : (
        <div className="space-y-1">
          <label htmlFor="shelf-move-target" className="block text-sm font-semibold">
            Hedef raf
          </label>
          <select
            id="shelf-move-target"
            aria-describedby="shelf-move-hint"
            value={targetId}
            disabled={saving}
            onChange={(event) => setTargetId(event.target.value)}
            className="farabi-input w-full rounded px-3 py-1.5 text-sm"
          >
            <option value="">Raf seçin…</option>
            {groups.map(({ unit, shelves: unitShelves }) => (
              <optgroup key={unit.id} label={unit.name}>
                {unitShelves.map((shelf) => (
                  <option key={shelf.id} value={shelf.id}>
                    {`${shelf.code}${shelf.label ? ` — ${shelf.label}` : ""} (${shelf.copyCount} nüsha)`}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <p
            id="shelf-move-hint"
            className="text-xs"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            {changesUnit && `Nüshalar ${target.libraryUnitName} birimine geçer. `}
            Kitaplar hedef raftakilerle birleşir, sonradan topluca ayrılamaz.
          </p>
        </div>
      )}

      {error && <ErrorBox message={error} />}

      <Actions>
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className={`farabi-btn-secondary ${BUTTON}`}
        >
          Vazgeç
        </button>
        <button
          type="button"
          onClick={handleMove}
          disabled={saving || !target}
          data-testid="shelf-move-confirm"
          className={`farabi-btn-primary ${BUTTON}`}
        >
          {saving ? "Taşınıyor..." : "Taşı"}
        </button>
      </Actions>
    </ModalDialog>
  );
}

export function EditShelvesDialog({
  shelves,
  units,
  returnFocusRef,
  onClose,
  onChanged,
}: ShelfBulkDialogProps & { units: LibraryUnitDto[] }) {
  const [selected] = useState(shelves);
  const [unitId, setUnitId] = useState("");
  const [changesLabel, setChangesLabel] = useState(false);
  const [label, setLabel] = useState("");
  const [changesClassification, setChangesClassification] = useState(false);
  const [presetId, setPresetId] = useState("");
  const [category, setCategory] = useState("");
  const [deweyRange, setDeweyRange] = useState("");
  const [blocked, setBlocked] = useState<ShelfBulkBlocked[]>([]);
  const { saving, error, run } = useBulkRequest();
  const finished = blocked.length > 0;

  const handlePresetChange = (nextId: string) => {
    setPresetId(nextId);
    const preset = DOS20_SHELF_PRESETS.find((p) => p.id === nextId);
    if (preset) {
      setCategory(preset.category);
      setDeweyRange(preset.deweyRange);
    }
  };

  const handleSave = () =>
    run(
      {
        action: "update",
        ids: selected.map((shelf) => shelf.id),
        changes: {
          ...(unitId ? { libraryUnitId: unitId } : {}),
          ...(changesLabel ? { label } : {}),
          ...(changesClassification
            ? {
                category: category.trim() || null,
                deweyRange: deweyRange.trim() || null,
              }
            : {}),
        },
      },
      (done) => {
        onChanged(
          `${done.updatedIds.length} raf güncellendi` +
            (done.movedCopyCount > 0
              ? `, ${done.movedCopyCount} nüsha yeni birime geçti.`
              : "."),
        );
        if (done.blocked.length === 0) onClose();
        else setBlocked(done.blocked);
      },
    );

  return (
    <ModalDialog
      labelledBy="shelf-edit-title"
      onClose={onClose}
      busy={saving}
      returnFocusRef={returnFocusRef}
      testId="shelf-edit-dialog"
    >
      <h2 id="shelf-edit-title" className="text-base font-bold font-editorial">
        Rafları Toplu Düzenle
      </h2>

      {finished ? (
        <BlockedList title="Değiştirilmeyen raflar" blocked={blocked} />
      ) : (
        <>
          <p className="text-sm">
            Değişiklik seçili {selected.length} rafın tümüne uygulanır.
          </p>
          <div className="space-y-1">
            <label htmlFor="shelf-edit-unit" className="block text-sm font-semibold">
              Birim
            </label>
            <select
              id="shelf-edit-unit"
              aria-describedby="shelf-edit-unit-hint"
              value={unitId}
              disabled={saving}
              onChange={(event) => setUnitId(event.target.value)}
              className="farabi-input w-full rounded px-3 py-1.5 text-sm"
            >
              <option value="">Değiştirme</option>
              {units.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name}
                </option>
              ))}
            </select>
            <p
              id="shelf-edit-unit-hint"
              className="text-xs"
              style={{ color: "var(--farabi-text-muted)" }}
            >
              Raflardaki nüshalar da yeni birime geçer.
            </p>
          </div>
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={changesLabel}
                disabled={saving}
                onChange={(event) => setChangesLabel(event.target.checked)}
              />
              Etiketi değiştir
            </label>
            {changesLabel && (
              <input
                type="text"
                aria-label="Yeni etiket"
                value={label}
                maxLength={120}
                disabled={saving}
                onChange={(event) => setLabel(event.target.value)}
                placeholder="Boş bırakılırsa etiket silinir"
                className="farabi-input w-full rounded px-3 py-1.5 text-sm"
              />
            )}
          </div>
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
              <input
                type="checkbox"
                data-testid="shelf-edit-category-toggle"
                checked={changesClassification}
                disabled={saving}
                onChange={(event) =>
                  setChangesClassification(event.target.checked)
                }
              />
              Kategori ve Dewey aralığını değiştir
            </label>
            {changesClassification && (
              <div className="space-y-2 pl-6">
                <div>
                  <label
                    htmlFor="shelf-edit-preset"
                    className="block text-xs font-semibold mb-1"
                  >
                    DOS 20 Hazır Bölüm
                  </label>
                  <select
                    id="shelf-edit-preset"
                    data-testid="shelf-edit-preset-select"
                    value={presetId}
                    disabled={saving}
                    onChange={(event) => handlePresetChange(event.target.value)}
                    className="farabi-input w-full rounded px-3 py-1.5 text-sm"
                  >
                    <option value="">Özel giriş veya hazır bölüm seçin…</option>
                    {DOS20_SHELF_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {`${preset.deweyRange} — ${preset.category}`}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="shelf-edit-category"
                    className="block text-xs font-semibold mb-1"
                  >
                    Kategori
                  </label>
                  <input
                    id="shelf-edit-category"
                    type="text"
                    data-testid="shelf-edit-category-input"
                    value={category}
                    maxLength={80}
                    disabled={saving}
                    onChange={(event) => setCategory(event.target.value)}
                    placeholder="Boş bırakılırsa kategori silinir"
                    className="farabi-input w-full rounded px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="shelf-edit-dewey"
                    className="block text-xs font-semibold mb-1"
                  >
                    Dewey Aralığı
                  </label>
                  <input
                    id="shelf-edit-dewey"
                    type="text"
                    data-testid="shelf-edit-dewey-input"
                    value={deweyRange}
                    maxLength={120}
                    spellCheck={false}
                    autoCorrect="off"
                    disabled={saving}
                    onChange={(event) => setDeweyRange(event.target.value)}
                    placeholder="Örn. 810-819 veya 810-819, 894.35"
                    className="farabi-input w-full rounded px-3 py-1.5 text-sm font-mono"
                  />
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {error && <ErrorBox message={error} />}

      <Actions>
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className={`farabi-btn-secondary ${BUTTON}`}
        >
          {finished ? "Kapat" : "Vazgeç"}
        </button>
        {!finished && (
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={
              saving || (!unitId && !changesLabel && !changesClassification)
            }
            data-testid="shelf-edit-save"
            className={`farabi-btn-primary ${BUTTON}`}
          >
            {saving ? "Kaydediliyor..." : "Kaydet"}
          </button>
        )}
      </Actions>
    </ModalDialog>
  );
}
