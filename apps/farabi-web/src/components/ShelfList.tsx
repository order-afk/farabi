import { useMemo, useState, type RefObject } from "react";
import { DOS20_SHELF_PRESETS, type ShelfLocationDto } from "@farabi/shared";
import { PaginationControls } from "./PaginationControls";

/** The library PC cannot draw hundreds of rows with controls at once. */
const PAGE_SIZE = 100;

const FILTERS = [
  { id: "all", label: "Tümü" },
  { id: "active", label: "Aktif" },
  { id: "inactive", label: "Pasif" },
] as const;

export type ShelfFilter = (typeof FILTERS)[number]["id"];

export interface ShelfEditDraft {
  label: string;
  category: string;
  deweyRange: string;
}

export function filterShelves(shelves: ShelfLocationDto[], filter: ShelfFilter) {
  return filter === "all"
    ? shelves
    : shelves.filter((shelf) => shelf.isActive === (filter === "active"));
}

interface ShelfListProps {
  shelves: ShelfLocationDto[];
  loading: boolean;
  canMutate: boolean;
  filter: ShelfFilter;
  selectedIds: ReadonlySet<string>;
  /** Gets the focus when the control that had it has left the list. */
  listRef: RefObject<HTMLDivElement | null>;
  onFilterChange: (filter: ShelfFilter) => void;
  onSelectionChange: (ids: Set<string>) => void;
  onToggleActive: (shelf: ShelfLocationDto) => void;
  onSaveDetails: (
    shelf: ShelfLocationDto,
    draft: ShelfEditDraft,
  ) => Promise<boolean>;
}

export function ShelfList({
  shelves,
  loading,
  canMutate,
  filter,
  selectedIds,
  listRef,
  onFilterChange,
  onSelectionChange,
  onToggleActive,
  onSaveDetails,
}: ShelfListProps) {
  const [page, setPage] = useState(1);
  const listed = useMemo(() => filterShelves(shelves, filter), [shelves, filter]);
  const pageCount = Math.max(1, Math.ceil(listed.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = listed.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );
  const selectedCount = listed.filter((shelf) => selectedIds.has(shelf.id)).length;
  const columnCount = canMutate ? 7 : 5;

  const setSelected = (ids: string[], selected: boolean) => {
    const next = new Set(selectedIds);
    for (const id of ids) {
      if (selected) next.add(id);
      else next.delete(id);
    }
    onSelectionChange(next);
  };

  return (
    <div
      ref={listRef}
      tabIndex={-1}
      role="group"
      aria-label="Raf listesi"
      data-testid="shelves-list"
      className="space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Raf durumu filtresi">
          {FILTERS.map(({ id, label }) => {
            const active = filter === id;
            return (
              <button
                key={id}
                type="button"
                data-testid={`shelf-filter-${id}`}
                aria-pressed={active}
                onClick={() => {
                  onFilterChange(id);
                  setPage(1);
                }}
                className={`${active ? "farabi-btn-primary" : "farabi-btn-secondary"} rounded px-3 py-1 text-xs font-semibold cursor-pointer tabular-nums`}
              >
                {`${label} (${filterShelves(shelves, id).length})`}
              </button>
            );
          })}
        </div>
        {canMutate && listed.length > 0 && (
          <GroupSelect shelves={listed} onAdd={(ids) => setSelected(ids, true)} />
        )}
      </div>

      <div className="farabi-sheet overflow-x-auto">
        <table
          data-testid="shelves-table"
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
              {canMutate && (
                <th className="px-3 py-2">
                  <input
                    type="checkbox"
                    aria-label="Listelenen tüm rafları seç"
                    data-testid="shelf-select-all"
                    className="h-4 w-4 cursor-pointer"
                    disabled={listed.length === 0}
                    checked={listed.length > 0 && selectedCount === listed.length}
                    ref={(box) => {
                      if (box) {
                        box.indeterminate =
                          selectedCount > 0 && selectedCount < listed.length;
                      }
                    }}
                    onChange={(e) =>
                      setSelected(
                        listed.map((shelf) => shelf.id),
                        e.target.checked,
                      )
                    }
                  />
                </th>
              )}
              <th className="px-3 py-2 font-bold">Raf Kodu</th>
              <th className="px-3 py-2 font-bold">Birim</th>
              <th className="px-3 py-2 font-bold">Kategori / Dewey / Etiket</th>
              <th className="px-3 py-2 font-bold text-right">Nüsha</th>
              <th className="px-3 py-2 font-bold">Durum</th>
              {canMutate && (
                <th className="px-3 py-2 font-bold text-right">İşlem</th>
              )}
            </tr>
          </thead>
          <tbody>
            {loading || listed.length === 0 ? (
              <tr>
                <td
                  colSpan={columnCount}
                  className="px-3 py-5 text-center text-sm"
                  style={{ color: "var(--farabi-text-muted)" }}
                >
                  {loading
                    ? "Raflar yükleniyor..."
                    : shelves.length === 0
                      ? "Henüz fiziksel raf oluşturulmadı. Yukarıdan A1–D4 raf dizisi oluşturabilirsiniz."
                      : filter === "active"
                        ? "Aktif raf yok."
                        : "Pasif raf yok."}
                </td>
              </tr>
            ) : (
              visible.map((shelf) => (
                <ShelfRow
                  key={shelf.id}
                  shelf={shelf}
                  canMutate={canMutate}
                  selected={selectedIds.has(shelf.id)}
                  onSelect={(selected) => setSelected([shelf.id], selected)}
                  onToggleActive={() => onToggleActive(shelf)}
                  onSaveDetails={(draft) => onSaveDetails(shelf, draft)}
                />
              ))
            )}
          </tbody>
        </table>
      </div>

      <PaginationControls
        page={currentPage}
        totalPages={pageCount}
        onPageChange={setPage}
        disabled={loading}
        ariaLabel="Raf listesi sayfalama"
      />
    </div>
  );
}

interface ShelfGroup {
  key: string;
  label: string;
  ids: string[];
}

/** Whole units, and the rows inside a unit: shelves whose codes start with the same letters. */
function groupShelves(shelves: ShelfLocationDto[]) {
  const units = new Map<string, ShelfGroup>();
  const rows = new Map<string, ShelfGroup>();
  const add = (
    groups: Map<string, ShelfGroup>,
    key: string,
    label: string,
    id: string,
  ) => {
    const group = groups.get(key) ?? { key, label, ids: [] };
    group.ids.push(id);
    groups.set(key, group);
  };
  for (const { id, code, libraryUnitId, libraryUnitName } of shelves) {
    add(units, `unit:${libraryUnitId}`, libraryUnitName, id);
    const letters = /^[A-Z]+/.exec(code)?.[0];
    if (letters) {
      add(
        rows,
        `row:${libraryUnitId}:${letters}`,
        `${libraryUnitName}: ${letters} sırası`,
        id,
      );
    }
  }
  return {
    units: [...units.values()],
    rows: [...rows.values()].filter((group) => group.ids.length > 1),
  };
}

function GroupSelect({
  shelves,
  onAdd,
}: {
  shelves: ShelfLocationDto[];
  onAdd: (ids: string[]) => void;
}) {
  const [key, setKey] = useState("");
  const { units, rows } = useMemo(() => groupShelves(shelves), [shelves]);
  const chosen = [...units, ...rows].find((group) => group.key === key);
  const option = ({ key, label, ids }: ShelfGroup) => (
    <option key={key} value={key}>
      {`${label} (${ids.length})`}
    </option>
  );

  return (
    <div className="flex items-center gap-2 min-w-0">
      <select
        aria-label="Raf grubu"
        data-testid="shelf-group-select"
        value={chosen?.key ?? ""}
        onChange={(e) => setKey(e.target.value)}
        className="farabi-input min-w-0 max-w-64 rounded px-2 py-1 text-xs"
      >
        <option value="">Birim veya sıra…</option>
        <optgroup label="Birimler">{units.map(option)}</optgroup>
        {rows.length > 0 && (
          <optgroup label="Raf sıraları">{rows.map(option)}</optgroup>
        )}
      </select>
      <button
        type="button"
        disabled={!chosen}
        onClick={() => chosen && onAdd(chosen.ids)}
        data-testid="shelf-group-add"
        className="farabi-btn-secondary shrink-0 rounded px-3 py-1 text-xs font-semibold cursor-pointer"
      >
        Grubu Seç
      </button>
    </div>
  );
}

function ShelfRow({
  shelf,
  canMutate,
  selected,
  onSelect,
  onToggleActive,
  onSaveDetails,
}: {
  shelf: ShelfLocationDto;
  canMutate: boolean;
  selected: boolean;
  onSelect: (selected: boolean) => void;
  onToggleActive: () => void;
  onSaveDetails: (draft: ShelfEditDraft) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<ShelfEditDraft | null>(null);
  const [saving, setSaving] = useState(false);

  const applyPreset = (presetId: string) => {
    const preset = DOS20_SHELF_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            category: preset.category,
            deweyRange: preset.deweyRange,
          }
        : prev,
    );
  };

  return (
    <tr
      data-testid={`shelf-row-${shelf.code}`}
      className="border-t"
      style={{
        borderColor: "var(--farabi-border)",
        ...(selected ? { backgroundColor: "var(--farabi-surface-subtle)" } : {}),
      }}
    >
      {canMutate && (
        <td className="px-3 py-2 align-top">
          <input
            type="checkbox"
            aria-label={`${shelf.code} rafını seç`}
            className="h-4 w-4 cursor-pointer"
            checked={selected}
            onChange={(e) => onSelect(e.target.checked)}
          />
        </td>
      )}
      <td className="px-3 py-2 align-top">
        <span
          className="rounded px-2 py-0.5 text-xs font-extrabold font-mono tabular-nums"
          style={
            shelf.isActive
              ? {
                  backgroundColor: "var(--farabi-primary)",
                  color: "var(--farabi-on-primary)",
                }
              : {
                  backgroundColor: "var(--farabi-surface-subtle)",
                  color: "var(--farabi-text-muted)",
                }
          }
        >
          {shelf.code}
        </span>
      </td>
      <td className="px-3 py-2 text-xs align-top">{shelf.libraryUnitName}</td>
      <td className="px-3 py-2 text-xs align-top">
        {draft !== null ? (
          <div className="space-y-1.5 min-w-52">
            <select
              aria-label={`${shelf.code} DOS 20 hazır bölüm seçimi`}
              data-testid={`shelf-inline-preset-${shelf.code}`}
              defaultValue=""
              disabled={saving}
              onChange={(e) => applyPreset(e.target.value)}
              className="farabi-input w-full rounded px-2 py-1 text-xs"
            >
              <option value="">DOS 20 hazır bölüm seç (isteğe bağlı)…</option>
              {DOS20_SHELF_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {`${preset.deweyRange} — ${preset.category}`}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              <input
                type="text"
                aria-label={`${shelf.code} raf kategorisi`}
                data-testid={`shelf-inline-category-${shelf.code}`}
                value={draft.category}
                maxLength={80}
                disabled={saving}
                onChange={(e) =>
                  setDraft({ ...draft, category: e.target.value })
                }
                placeholder="Kategori (ör. Türk Edebiyatı)"
                className="farabi-input rounded px-2 py-1 text-xs"
              />
              <input
                type="text"
                aria-label={`${shelf.code} Dewey aralığı`}
                data-testid={`shelf-inline-dewey-${shelf.code}`}
                value={draft.deweyRange}
                maxLength={120}
                spellCheck={false}
                autoCorrect="off"
                disabled={saving}
                onChange={(e) =>
                  setDraft({ ...draft, deweyRange: e.target.value })
                }
                placeholder="Dewey (ör. 810-819)"
                className="farabi-input rounded px-2 py-1 text-xs font-mono"
              />
            </div>
            <div className="flex flex-wrap gap-1.5 items-center">
              <input
                type="text"
                aria-label={`${shelf.code} rafının etiketi`}
                data-testid={`shelf-inline-label-${shelf.code}`}
                value={draft.label}
                maxLength={120}
                disabled={saving}
                onChange={(e) => setDraft({ ...draft, label: e.target.value })}
                placeholder="Raf notu / etiketi (isteğe bağlı)"
                className="farabi-input flex-1 min-w-32 rounded px-2 py-1 text-xs"
              />
              <button
                type="button"
                disabled={saving}
                data-testid={`shelf-inline-save-${shelf.code}`}
                onClick={() => {
                  setSaving(true);
                  void onSaveDetails(draft).then((saved) => {
                    setSaving(false);
                    if (saved) setDraft(null);
                  });
                }}
                className="farabi-btn-primary rounded px-2 py-1 text-[11px] font-bold cursor-pointer"
              >
                {saving ? "..." : "Kaydet"}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => setDraft(null)}
                className="farabi-btn-secondary rounded px-2 py-1 text-[11px] cursor-pointer"
              >
                İptal
              </button>
            </div>
          </div>
        ) : shelf.category || shelf.deweyRange || shelf.label ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {shelf.category && (
              <span
                className="rounded px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: "var(--farabi-teal-soft)",
                  color: "var(--farabi-teal-text)",
                }}
              >
                {shelf.category}
              </span>
            )}
            {shelf.deweyRange && (
              <span
                className="rounded border px-1.5 py-0.5 text-[11px] font-mono font-semibold tabular-nums"
                style={{
                  backgroundColor: "var(--farabi-surface-subtle)",
                  borderColor: "var(--farabi-border-strong)",
                  color: "var(--farabi-text)",
                }}
              >
                {shelf.deweyRange}
              </span>
            )}
            {shelf.label && shelf.label !== shelf.category && (
              <span style={{ color: "var(--farabi-text-muted)" }}>
                {shelf.label}
              </span>
            )}
          </div>
        ) : (
          <span>—</span>
        )}
      </td>
      <td
        data-testid="shelf-copy-count"
        className="px-3 py-2 text-right font-mono text-xs tabular-nums align-top"
      >
        {shelf.copyCount}
      </td>
      <td className="px-3 py-2 text-xs font-semibold align-top">
        {canMutate ? (
          <button
            type="button"
            role="switch"
            aria-checked={shelf.isActive}
            aria-label={`${shelf.code} rafı aktif`}
            onClick={onToggleActive}
            className="flex items-center gap-2 rounded py-1 cursor-pointer"
          >
            <span
              aria-hidden="true"
              className="relative block h-5 w-9 shrink-0 rounded-full border"
              style={{
                backgroundColor: shelf.isActive
                  ? "var(--farabi-teal-solid)"
                  : "var(--farabi-surface-subtle)",
                borderColor: shelf.isActive
                  ? "var(--farabi-teal-solid)"
                  : "var(--farabi-border-control)",
              }}
            >
              <span
                className="absolute top-0.5 h-3.5 w-3.5 rounded-full"
                style={{
                  left: shelf.isActive ? "18px" : "2px",
                  backgroundColor: shelf.isActive
                    ? "var(--farabi-on-teal)"
                    : "var(--farabi-text-muted)",
                }}
              />
            </span>
            <span className="w-8 text-left">{shelf.isActive ? "Aktif" : "Pasif"}</span>
          </button>
        ) : shelf.isActive ? (
          "Aktif"
        ) : (
          "Pasif"
        )}
      </td>
      {canMutate && (
        <td className="px-3 py-2 text-right align-top">
          <button
            type="button"
            aria-label={`${shelf.code} rafını düzenle`}
            data-testid={`shelf-edit-${shelf.code}`}
            onClick={() =>
              setDraft({
                label: shelf.label ?? "",
                category: shelf.category ?? "",
                deweyRange: shelf.deweyRange ?? "",
              })
            }
            className="farabi-btn-secondary rounded px-2 py-1 text-[11px] font-semibold cursor-pointer"
          >
            Düzenle
          </button>
        </td>
      )}
    </tr>
  );
}
