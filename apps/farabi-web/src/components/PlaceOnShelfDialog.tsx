import { useMemo, useRef, useState, type FormEvent, type RefObject } from "react";
import {
  COPY_LOAN_STATUS_LABELS_TR,
  formatShelfSuggestionLabel,
  inferDos20Preset,
  rankShelvesForDewey,
  readCopyLabel,
  type LibraryUnitDto,
  type ShelfLocationDto,
  type ShelfPlacementResponse,
} from "@farabi/shared";
import { useBarcodeScanner } from "../hooks/useBarcodeScanner";
import { formatApiError } from "../lib/api-client";
import { placeCopyOnShelf } from "../lib/inventory-client";
import CameraBarcodeScannerModal from "./CameraBarcodeScannerModal";
import { ModalDialog } from "./ModalDialog";

const MAX_SHOWN = 20;
const BUTTON = "rounded px-3.5 py-1.5 text-sm font-bold cursor-pointer";

type Placement = ShelfPlacementResponse & { key: number; shelfCode: string };
/** A scan that was not saved. It stays in sight until the book is scanned again. */
interface FailedScan {
  key: number;
  assetNumber: string | null;
  message: string;
}

interface PlaceOnShelfDialogProps {
  shelves: ShelfLocationDto[];
  /** The active ones. */
  units: LibraryUnitDto[];
  initialShelfId: string;
  returnFocusRef: RefObject<HTMLElement | null>;
  onClose: () => void;
}

function formatShelfOptionLabel(item: ShelfLocationDto): string {
  const detail = item.category || item.label;
  let text = item.code;
  if (detail) text += ` — ${detail}`;
  if (item.deweyRange) text += ` (${item.deweyRange})`;
  return text;
}

function describePlacement(placement: Placement): string {
  const parts = [
    placement.alreadyThere
      ? `zaten ${placement.shelfCode} rafında`
      : placement.previousShelfCode
        ? `${placement.previousShelfCode} → ${placement.shelfCode}`
        : `${placement.shelfCode} rafına yerleşti`,
  ];
  if (placement.newUnitName) parts.push(`birimi artık ${placement.newUnitName}`);
  return parts.join(", ");
}

function statusWarning({ loanStatus }: Placement): string | null {
  if (loanStatus === "available") return null;
  const status = `Sistemde “${COPY_LOAN_STATUS_LABELS_TR[loanStatus]}” görünüyor.`;
  return loanStatus === "loaned"
    ? `${status} Kitap geri geldiyse Dolaşım Masası'ndan iade alın.`
    : status;
}

/**
 * Scan after scan puts books on one shelf. The shelf is chosen first and its list then goes away:
 * a scanner types like a keyboard, and would pick another shelf in a list that has the focus.
 */
export function PlaceOnShelfDialog({
  shelves,
  units,
  initialShelfId,
  returnFocusRef,
  onClose,
}: PlaceOnShelfDialogProps) {
  const [chosenId, setChosenId] = useState(initialShelfId);
  const [deweyHint, setDeweyHint] = useState("");
  const [shelf, setShelf] = useState<ShelfLocationDto | null>(null);
  /** Known from the first answer on: the list of shelves is older than this dialog. */
  const [shelfCount, setShelfCount] = useState<number | null>(null);
  const [input, setInput] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const [placedCount, setPlacedCount] = useState(0);
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [failures, setFailures] = useState<FailedScan[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const nextKey = useRef(0);
  /** Books are scanned faster than the server answers, so the scans wait in line. */
  const queue = useRef(Promise.resolve());

  const groups = useMemo(
    () =>
      units
        .map((unit) => ({
          unit,
          shelves: shelves.filter(
            (item) => item.isActive && item.libraryUnitId === unit.id,
          ),
        }))
        .filter((group) => group.shelves.length > 0),
    [shelves, units],
  );
  const activeShelves = useMemo(
    () => groups.flatMap((group) => group.shelves),
    [groups],
  );
  const chosen = activeShelves.find((item) => item.id === chosenId);

  const deweySuggestions = useMemo(
    () => rankShelvesForDewey(deweyHint, activeShelves).slice(0, 3),
    [deweyHint, activeShelves],
  );
  const inferredPreset = useMemo(() => inferDos20Preset(deweyHint), [deweyHint]);

  const addFailure = (assetNumber: string | null, message: string) => {
    const key = (nextKey.current += 1);
    setFailures((prev) => [
      { key, assetNumber, message },
      // One line for each book, and one for each kind of wrong barcode.
      ...prev.filter((item) =>
        assetNumber ? item.assetNumber !== assetNumber : item.message !== message,
      ),
    ]);
  };

  const place = async (target: ShelfLocationDto, assetNumber: string) => {
    try {
      const result = await placeCopyOnShelf(target.id, assetNumber);
      const key = (nextKey.current += 1);
      setPlacements((prev) =>
        [{ ...result, key, shelfCode: target.code }, ...prev].slice(0, MAX_SHOWN),
      );
      setShelfCount(result.shelfCopyCount);
      if (!result.alreadyThere) setPlacedCount((prev) => prev + 1);
      setFailures((prev) => prev.filter((item) => item.assetNumber !== assetNumber));
    } catch (err) {
      addFailure(assetNumber, formatApiError(err, "Kitap rafa yerleştirilemedi."));
    } finally {
      setWaiting((prev) => prev - 1);
    }
  };

  const handleCode = (code: string) => {
    if (!shelf || !code.trim()) return;
    const label = readCopyLabel(code);
    if (!label.ok) {
      addFailure(null, label.message);
      return;
    }
    setWaiting((prev) => prev + 1);
    queue.current = queue.current.then(() => place(shelf, label.assetNumber));
  };

  useBarcodeScanner({ enabled: shelf !== null && !cameraOpen, onScan: handleCode });

  const handleStart = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!chosen) return;
    setShelf(chosen);
    setShelfCount(null);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Emptied at once: text left behind would be glued to the next scan.
    setInput("");
    handleCode(input);
  };

  return (
    <>
      <ModalDialog
        labelledBy="place-title"
        onClose={onClose}
        busy={waiting > 0}
        returnFocusRef={returnFocusRef}
        testId="place-dialog"
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-md border p-5 space-y-4"
      >
        <h2 id="place-title" className="text-base font-bold font-editorial">
          Kitapları Rafa Yerleştir
        </h2>

        {!shelf ? (
          <form onSubmit={handleStart} className="space-y-4">
            {groups.length === 0 ? (
              <p className="text-sm font-semibold">
                Aktif raf yok. Önce bir raf ekleyin.
              </p>
            ) : (
              <>
                <div className="space-y-1">
                  <label htmlFor="place-shelf" className="block text-sm font-semibold">
                    Hangi rafa?
                  </label>
                  <select
                    id="place-shelf"
                    aria-describedby="place-shelf-hint"
                    value={chosen?.id ?? ""}
                    onChange={(event) => setChosenId(event.target.value)}
                    className="farabi-input w-full rounded px-3 py-1.5 text-sm"
                  >
                    <option value="">Raf seçin…</option>
                    {groups.map(({ unit, shelves: unitShelves }) => (
                      <optgroup key={unit.id} label={unit.name}>
                        {unitShelves.map((item) => (
                          <option key={item.id} value={item.id}>
                            {formatShelfOptionLabel(item)}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  <p
                    id="place-shelf-hint"
                    className="text-xs"
                    style={{ color: "var(--farabi-text-muted)" }}
                  >
                    Rafı seçtikten sonra kitapların kütüphane etiketlerini art arda
                    okutun.
                  </p>
                </div>

                {activeShelves.some((item) => Boolean(item.deweyRange)) && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="place-dewey-hint"
                      className="block text-xs font-semibold"
                    >
                      Dewey koduna göre raf öner (isteğe bağlı)
                    </label>
                    <input
                      id="place-dewey-hint"
                      type="text"
                      value={deweyHint}
                      spellCheck={false}
                      autoCorrect="off"
                      onChange={(event) => setDeweyHint(event.target.value)}
                      placeholder="Örn. 813.01 veya 956.1"
                      data-testid="place-dewey-input"
                      className="farabi-input w-full rounded px-3 py-1.5 text-xs font-mono"
                    />
                    {deweySuggestions.length > 0 ? (
                      <div
                        data-testid="place-dewey-suggestions"
                        className="flex flex-wrap gap-1.5 pt-0.5"
                      >
                        {deweySuggestions.map(({ shelf: suggested }) => {
                          const isChosen = chosenId === suggested.id;
                          return (
                            <button
                              key={suggested.id}
                              type="button"
                              data-testid={`place-suggest-shelf-${suggested.code}`}
                              onClick={() => setChosenId(suggested.id)}
                              className={`${isChosen ? "farabi-btn-primary" : "farabi-btn-secondary"} rounded px-2.5 py-1 text-xs font-semibold cursor-pointer text-left`}
                            >
                              {`Önerilen raf: ${formatShelfSuggestionLabel(suggested)}`}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      deweyHint.trim().length > 0 &&
                      inferredPreset && (
                        <p
                          className="text-xs"
                          style={{ color: "var(--farabi-text-muted)" }}
                        >
                          {`DOS 20: ${inferredPreset.category} (${inferredPreset.deweyRange}) için eşleşen aktif raf bulunamadı.`}
                        </p>
                      )
                    )}
                  </div>
                )}
              </>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className={`farabi-btn-secondary ${BUTTON}`}
              >
                {placedCount > 0 ? "Bitir" : "Vazgeç"}
              </button>
              <button
                type="submit"
                disabled={!chosen}
                data-testid="place-start"
                className={`farabi-btn-primary ${BUTTON}`}
              >
                Okutmaya Başla
              </button>
            </div>
          </form>
        ) : (
          <>
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded border-2 px-3 py-2.5"
              style={{ borderColor: "var(--farabi-primary)" }}
            >
              <div className="min-w-0">
                <p data-testid="place-shelf-name" className="text-lg font-bold break-words">
                  {shelf.code}
                  {shelf.label ? ` — ${shelf.label}` : ""}
                </p>
                {(shelf.category || shelf.deweyRange) && (
                  <p className="text-xs font-semibold" style={{ color: "var(--farabi-teal-text)" }}>
                    {[shelf.category, shelf.deweyRange ? `(${shelf.deweyRange})` : null]
                      .filter(Boolean)
                      .join(" ")}
                  </p>
                )}
                <p
                  data-testid="place-shelf-count"
                  className="text-xs tabular-nums"
                  style={{ color: "var(--farabi-text-muted)" }}
                >
                  {shelf.libraryUnitName}
                  {shelfCount !== null && ` · Rafta ${shelfCount} nüsha`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShelf(null)}
                disabled={waiting > 0}
                data-testid="place-change-shelf"
                className="farabi-btn-secondary rounded px-3 py-1.5 text-xs font-semibold cursor-pointer"
              >
                Rafı Değiştir
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-1">
              <label htmlFor="place-code" className="block text-sm font-semibold">
                Kitap etiketi
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id="place-code"
                  ref={inputRef}
                  type="text"
                  autoFocus
                  autoComplete="off"
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  placeholder="Okutun veya demirbaş no yazın"
                  data-testid="place-code"
                  className="farabi-input flex-1 min-w-40 rounded px-3 py-1.5 text-sm font-mono tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => setCameraOpen(true)}
                  data-testid="place-camera"
                  className="farabi-btn-secondary rounded px-3 py-1.5 text-sm font-semibold cursor-pointer"
                >
                  Kamera
                </button>
                <button
                  type="submit"
                  disabled={!input.trim()}
                  data-testid="place-submit"
                  className="farabi-btn-secondary rounded px-3 py-1.5 text-sm font-semibold cursor-pointer"
                >
                  Yerleştir
                </button>
              </div>
            </form>
          </>
        )}

        {failures.length > 0 && (
          <div
            role="alert"
            data-testid="place-failures"
            className="rounded border-2 p-3 text-sm space-y-2"
            style={{
              backgroundColor: "var(--farabi-danger-soft)",
              borderColor: "var(--farabi-danger)",
              color: "var(--farabi-danger-text)",
            }}
          >
            <p className="font-bold">Kaydedilmedi</p>
            <ul className="max-h-32 overflow-y-auto space-y-1" tabIndex={0} aria-label="Kaydedilmeyen okutmalar">
              {failures.map((item) => (
                <li key={item.key}>
                  {item.assetNumber && (
                    <span className="font-mono font-bold">{item.assetNumber}: </span>
                  )}
                  {item.message}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => {
                setFailures([]);
                inputRef.current?.focus();
              }}
              className="farabi-btn-secondary rounded px-3 py-1 text-xs font-semibold cursor-pointer"
            >
              Uyarıyı Kapat
            </button>
          </div>
        )}

        {(placements.length > 0 || waiting > 0) && (
          <div className="space-y-1.5">
            <p role="status" data-testid="place-summary" className="text-sm font-bold tabular-nums">
              {`${placedCount} kitap yerleştirildi`}
              {waiting > 0 && `, ${waiting} okutma sırada`}
            </p>
            <ul
              data-testid="place-log"
              tabIndex={0}
              aria-label="Son okutulanlar"
              className="max-h-56 overflow-y-auto rounded border text-sm"
              style={{ borderColor: "var(--farabi-border)" }}
            >
              {placements.map((item) => {
                const warning = statusWarning(item);
                const suggested = item.deweyCode
                  ? rankShelvesForDewey(item.deweyCode, activeShelves)[0]?.shelf
                  : undefined;
                const showSwitchHint =
                  suggested && shelf && suggested.id !== shelf.id;
                return (
                  <li
                    key={item.key}
                    className="border-t first:border-t-0 px-3 py-1.5"
                    style={{ borderColor: "var(--farabi-border)" }}
                  >
                    <p className="font-semibold break-words">{item.materialTitle}</p>
                    <p className="text-xs" style={{ color: "var(--farabi-text-muted)" }}>
                      <span className="font-mono">{item.assetNumber}</span>
                      {` · ${describePlacement(item)}`}
                    </p>
                    {showSwitchHint && (
                      <div className="mt-1">
                        <button
                          type="button"
                          disabled={waiting > 0}
                          data-testid={`place-log-suggest-${suggested.code}`}
                          onClick={() => {
                            setChosenId(suggested.id);
                            setShelf(suggested);
                            setShelfCount(null);
                          }}
                          className="farabi-btn-secondary rounded px-2 py-0.5 text-xs font-semibold cursor-pointer"
                        >
                          {`Önerilen raf: ${formatShelfSuggestionLabel(suggested)} (Rafa geç)`}
                        </button>
                      </div>
                    )}
                    {warning && (
                      <p
                        className="mt-1 rounded px-2 py-1 text-xs font-semibold"
                        style={{
                          backgroundColor: "var(--warning-bg)",
                          color: "var(--warning-fg)",
                        }}
                      >
                        {warning}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {shelf && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={waiting > 0}
              data-testid="place-finish"
              className={`farabi-btn-primary ${BUTTON}`}
            >
              Bitir
            </button>
          </div>
        )}
      </ModalDialog>

      <CameraBarcodeScannerModal
        open={cameraOpen}
        title="Kitap Etiketi Okut"
        hint="Kütüphane etiketindeki barkodu çerçeve içine hizalayın."
        onDetected={(value) => {
          setCameraOpen(false);
          handleCode(value);
        }}
        onClose={() => setCameraOpen(false)}
      />
    </>
  );
}
