import {
  MATERIAL_TYPES,
  MATERIAL_TYPE_LABELS_TR,
  type MaterialType,
} from "@farabi/shared";
import type { MaterialFormValues } from "../lib/material-form";

interface MaterialFieldsProps {
  values: MaterialFormValues;
  onChange: (values: MaterialFormValues) => void;
  /** Imported titles may have no author, and must be correctable all the same. */
  authorRequired?: boolean;
  /** Opens the camera, which the caller shows. */
  onScanIsbn: () => void;
}

/** The bibliographic fields of a title, for a new one and for corrections. */
export function MaterialFields({
  values,
  onChange,
  authorRequired = false,
  onScanIsbn,
}: MaterialFieldsProps) {
  const set = (patch: Partial<MaterialFormValues>) =>
    onChange({ ...values, ...patch });

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div>
        <label
          htmlFor="material-field-title"
          className="block text-xs font-semibold mb-1"
        >
          Kitap Başlığı *
        </label>
        <input
          id="material-field-title"
          type="text"
          required
          value={values.title}
          onChange={(e) => set({ title: e.target.value })}
          data-testid="material-title-input"
          className="farabi-input w-full rounded px-3 py-1.5 text-sm"
        />
      </div>

      <div>
        <label
          htmlFor="material-field-author"
          className="block text-xs font-semibold mb-1"
        >
          {authorRequired ? "Yazar *" : "Yazar"}
        </label>
        <input
          id="material-field-author"
          type="text"
          required={authorRequired}
          value={values.author}
          onChange={(e) => set({ author: e.target.value })}
          data-testid="material-author-input"
          className="farabi-input w-full rounded px-3 py-1.5 text-sm"
        />
      </div>

      <div>
        <label
          htmlFor="material-field-isbn"
          className="block text-xs font-semibold mb-1"
        >
          ISBN (İsteğe bağlı)
        </label>
        <div className="flex gap-2">
          <input
            id="material-field-isbn"
            type="text"
            value={values.isbn}
            onChange={(e) => set({ isbn: e.target.value })}
            onKeyDown={(e) => {
              // A USB scanner ends with Enter; that must not save a half-filled form.
              if (e.key === "Enter") e.preventDefault();
            }}
            data-testid="material-isbn-input"
            placeholder="978..."
            className="farabi-input flex-1 min-w-0 rounded px-3 py-1.5 text-sm font-mono tabular-nums"
          />
          <button
            type="button"
            onClick={onScanIsbn}
            data-testid="material-isbn-camera-button"
            className="farabi-btn-secondary rounded px-3 py-1.5 text-xs font-semibold cursor-pointer shrink-0"
          >
            Kamera
          </button>
        </div>
      </div>

      <div>
        <label
          htmlFor="material-field-type"
          className="block text-xs font-semibold mb-1"
        >
          Materyal Türü
        </label>
        <select
          id="material-field-type"
          value={values.materialType}
          onChange={(e) => set({ materialType: e.target.value as MaterialType })}
          data-testid="material-type-select"
          className="farabi-input w-full rounded px-3 py-1.5 text-sm"
        >
          {MATERIAL_TYPES.map((type) => (
            <option key={type} value={type}>
              {MATERIAL_TYPE_LABELS_TR[type]}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label
          htmlFor="material-field-publisher"
          className="block text-xs font-semibold mb-1"
        >
          Yayınevi
        </label>
        <input
          id="material-field-publisher"
          type="text"
          value={values.publisher}
          onChange={(e) => set({ publisher: e.target.value })}
          data-testid="material-publisher-input"
          className="farabi-input w-full rounded px-3 py-1.5 text-sm"
        />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div>
          <label
            htmlFor="material-field-year"
            className="block text-xs font-semibold mb-1"
          >
            Basım Yılı
          </label>
          <input
            id="material-field-year"
            type="number"
            min={1450}
            max={2100}
            value={values.publicationYear}
            onChange={(e) => set({ publicationYear: e.target.value })}
            className="farabi-input w-full rounded px-2 py-1.5 text-sm tabular-nums"
          />
        </div>
        <div>
          <label
            htmlFor="material-field-edition"
            className="block text-xs font-semibold mb-1"
          >
            Basım No
          </label>
          <input
            id="material-field-edition"
            type="number"
            min={1}
            max={1000}
            value={values.editionNumber}
            onChange={(e) => set({ editionNumber: e.target.value })}
            className="farabi-input w-full rounded px-2 py-1.5 text-sm tabular-nums"
          />
        </div>
        <div>
          <label
            htmlFor="material-field-dewey"
            className="block text-xs font-semibold mb-1"
          >
            Dewey
          </label>
          <input
            id="material-field-dewey"
            type="text"
            value={values.deweyCode}
            onChange={(e) => set({ deweyCode: e.target.value })}
            placeholder="813"
            className="farabi-input w-full rounded px-2 py-1.5 text-sm tabular-nums"
          />
        </div>
        <div>
          <label
            htmlFor="material-field-page-count"
            className="block text-xs font-semibold mb-1"
          >
            Sayfa Sayısı
          </label>
          <input
            id="material-field-page-count"
            type="number"
            min={1}
            max={20000}
            value={values.pageCount}
            onChange={(e) => set({ pageCount: e.target.value })}
            placeholder="232"
            data-testid="material-page-count-input"
            className="farabi-input w-full rounded px-2 py-1.5 text-sm tabular-nums"
          />
        </div>
      </div>
    </div>
  );
}
