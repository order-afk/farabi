import { useState } from "react";
import { formatApiError } from "../lib/api-client";
import { ModalDialog } from "./ModalDialog";
import { OneTimeCredentials, type IssuedLogin } from "./OneTimeCredentials";

interface ResetPasswordDialogProps {
  title: string;
  issuedTitle: string;
  testId: string;
  account: { fullName: string; username: string };
  reset: () => Promise<IssuedLogin>;
  onClose: () => void;
}

export function ResetPasswordDialog({
  title,
  issuedTitle,
  testId,
  account,
  reset,
  onClose,
}: ResetPasswordDialogProps) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<IssuedLogin | null>(null);

  const handleConfirm = async () => {
    setSaving(true);
    setError(null);
    try {
      setIssued(await reset());
    } catch (err) {
      setError(formatApiError(err, "Parola sıfırlanamadı."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      labelledBy="reset-password-title"
      onClose={onClose}
      // The password is shown only once: Escape must not throw it away.
      busy={saving || issued !== null}
      testId={testId}
    >
      <h2 id="reset-password-title" className="text-base font-bold">
        {issued ? issuedTitle : title}
      </h2>

      {issued ? (
        <OneTimeCredentials issued={issued} onClose={onClose} />
      ) : (
        <>
          <p className="text-sm">
            <strong>{account.fullName}</strong>{" "}
            <span className="font-mono">({account.username})</span> için önceki
            parola ve açık oturumlar geçersiz olur, yeni bir geçici parola
            oluşturulur.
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
              onClick={onClose}
              disabled={saving}
              className="farabi-btn-secondary px-3 py-1.5 text-sm"
            >
              Vazgeç
            </button>
            <button
              type="button"
              onClick={() => void handleConfirm()}
              disabled={saving}
              className="farabi-btn-primary px-3.5 py-1.5 text-sm font-bold"
            >
              {saving ? "Sıfırlanıyor..." : "Onayla ve Sıfırla"}
            </button>
          </div>
        </>
      )}
    </ModalDialog>
  );
}
