import { useState, type RefObject } from "react";
import { formatApiError } from "../lib/api-client";
import { ModalDialog } from "./ModalDialog";

interface DeactivateAccountDialogProps {
  title: string;
  /** What else ends besides the login, as the end of a sentence. */
  consequence: string;
  testId: string;
  account: { fullName: string; username: string };
  deactivate: () => Promise<unknown>;
  /** Gets the focus back when the row with the opening button has left the list. */
  returnFocusRef: RefObject<HTMLElement | null>;
  onCancel: () => void;
  onDeactivated: () => void;
}

export function DeactivateAccountDialog({
  title,
  consequence,
  testId,
  account,
  deactivate,
  returnFocusRef,
  onCancel,
  onDeactivated,
}: DeactivateAccountDialogProps) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    setSaving(true);
    setError(null);
    try {
      await deactivate();
      onDeactivated();
    } catch (err) {
      setError(formatApiError(err, "Hesap pasife alınamadı."));
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      labelledBy="deactivate-account-title"
      onClose={onCancel}
      busy={saving}
      returnFocusRef={returnFocusRef}
      testId={testId}
    >
      <h2 id="deactivate-account-title" className="text-base font-bold">
        {title}
      </h2>

      <p className="text-sm">
        <strong>{account.fullName}</strong>{" "}
        <span className="font-mono">({account.username})</span> için açık
        oturumlar sonlandırılır{consequence}. Hesap daha sonra yeniden
        etkinleştirilebilir.
      </p>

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
          type="button"
          onClick={() => void handleConfirm()}
          disabled={saving}
          className="farabi-btn-danger px-3.5 py-1.5 text-sm font-bold"
        >
          {saving ? "Pasife alınıyor..." : "Pasife Al"}
        </button>
      </div>
    </ModalDialog>
  );
}
