import { useState, type FormEvent } from "react";
import {
  getDefaultIsLoanable,
  parseBarcode,
  type MaterialSummaryDto,
} from "@farabi/shared";
import { useBarcodeScanner } from "../hooks/useBarcodeScanner";
import { formatApiError } from "../lib/api-client";
import { updateMaterial } from "../lib/inventory-client";
import { changedMaterialFields, materialFormValues } from "../lib/material-form";
import CameraBarcodeScannerModal from "./CameraBarcodeScannerModal";
import { MaterialFields } from "./MaterialFields";
import { ModalDialog } from "./ModalDialog";

interface EditMaterialDialogProps {
  material: MaterialSummaryDto;
  onCancel: () => void;
  onSaved: (updated: MaterialSummaryDto) => void;
}

export function EditMaterialDialog({
  material,
  onCancel,
  onSaved,
}: EditMaterialDialogProps) {
  const [values, setValues] = useState(() => materialFormValues(material));
  const [isLoanable, setIsLoanable] = useState(material.isLoanable);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const changes = {
    ...changedMaterialFields(material, values),
    ...(isLoanable === material.isLoanable ? {} : { isLoanable }),
  };
  const hasChanges = Object.keys(changes).length > 0;

  const setIsbn = (isbn: string) => setValues((prev) => ({ ...prev, isbn }));

  // Outside a field, so that a book can be scanned as soon as the dialog is open.
  useBarcodeScanner({
    enabled: !cameraOpen && !saving,
    onScan: (code) => {
      const parsed = parseBarcode(code);
      if (parsed.kind === "ISBN_13") setIsbn(parsed.normalized);
    },
  });

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || !hasChanges) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      onSaved(await updateMaterial(material.schoolMaterialId, changes));
    } catch (err) {
      setError(formatApiError(err, "Eser bilgileri güncellenemedi."));
      setSaving(false);
    }
  };

  return (
    <>
      <ModalDialog
        labelledBy="edit-material-title"
        onClose={onCancel}
        busy={saving}
        testId="edit-material-dialog"
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-md border p-5 space-y-4"
      >
        <div>
          <h2 id="edit-material-title" className="text-base font-bold">
            Eser Bilgilerini Düzenle
          </h2>
          <p className="text-xs mt-1" style={{ color: "var(--farabi-text-muted)" }}>
            Bilgiler eserin bütün nüshalarında değişir. ISBN eklemek için kitabın
            arkasındaki barkodu okutabilirsiniz.
          </p>
        </div>

        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
          <MaterialFields
            values={values}
            onChange={(next) => {
              if (next.materialType !== values.materialType) {
                setIsLoanable(getDefaultIsLoanable(next.materialType));
              }
              setValues(next);
            }}
            onScanIsbn={() => setCameraOpen(true)}
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={isLoanable}
              onChange={(event) => setIsLoanable(event.target.checked)}
            />
            Ödünç verilebilir
          </label>

          {error && (
            <div
              role="alert"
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

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              className="farabi-btn-secondary px-3 py-1.5 text-sm"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={saving || !hasChanges}
              className="farabi-btn-primary px-3.5 py-1.5 text-sm font-bold"
            >
              {saving ? "Kaydediliyor..." : "Kaydet"}
            </button>
          </div>
        </form>
      </ModalDialog>
      <CameraBarcodeScannerModal
        open={cameraOpen}
        title="ISBN Barkodu Okut"
        hint="Kitabın arka kapağındaki ISBN barkodunu çerçeve içine hizalayın."
        onDetected={(value) => {
          setCameraOpen(false);
          setIsbn(value);
        }}
        onClose={() => setCameraOpen(false)}
      />
    </>
  );
}
