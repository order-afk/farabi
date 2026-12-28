import { useState } from "react";

export interface IssuedLogin {
  readonly schoolCode: string;
  readonly username: string;
  readonly temporaryPassword: string;
}

interface OneTimeCredentialsProps {
  issued: IssuedLogin;
  onClose: () => void;
}

/** Login details that the server hands out only once, for a dialog that shows nothing else. */
export function OneTimeCredentials({ issued, onClose }: OneTimeCredentialsProps) {
  const { schoolCode, username, temporaryPassword } = issued;
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  const handleCopy = async () => {
    const text = `Okul Kodu: ${schoolCode}\nKullanıcı Adı: ${username}\nGeçici Parola: ${temporaryPassword}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopyFeedback("Bilgiler panoya kopyalandı.");
      } else {
        setCopyFeedback(
          "Otomatik kopyalama desteklenmiyor; lütfen manuel seçip kopyalayın.",
        );
      }
    } catch {
      setCopyFeedback("Panoya kopyalanamadı; lütfen manuel seçip kopyalayın.");
    }
  };

  return (
    <>
      <p
        className="rounded border p-2.5 text-xs font-medium"
        style={{
          backgroundColor: "var(--farabi-gold-soft)",
          borderColor: "var(--farabi-gold)",
          color: "var(--farabi-gold-text)",
        }}
      >
        Bu geçici parola yalnızca bir kez gösterilir. Bilgileri hesabın sahibine
        iletmeden pencereyi kapatmayın. Hesabın sahibi bu parolayla girince
        kendi parolasını belirler.
      </p>
      <dl
        className="rounded border p-3 space-y-2 text-sm tabular-nums"
        style={{
          backgroundColor: "var(--farabi-surface-subtle)",
          borderColor: "var(--farabi-border)",
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <dt style={{ color: "var(--farabi-text-muted)" }}>Okul Kodu</dt>
          <dd className="font-mono font-bold" data-testid="reset-school-code">
            {schoolCode}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt style={{ color: "var(--farabi-text-muted)" }}>Kullanıcı Adı</dt>
          <dd
            className="font-mono font-bold break-all"
            data-testid="reset-username"
          >
            {username}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt style={{ color: "var(--farabi-text-muted)" }}>Geçici Parola</dt>
          <dd
            className="font-mono font-bold select-all"
            data-testid="reset-temp-password"
          >
            {temporaryPassword}
          </dd>
        </div>
      </dl>

      {copyFeedback && (
        <p
          role="status"
          data-testid="reset-copy-feedback"
          className="text-xs font-medium no-print"
          style={{ color: "var(--farabi-text-muted)" }}
        >
          {copyFeedback}
        </p>
      )}

      <div className="flex justify-end gap-2 no-print">
        <button
          type="button"
          onClick={() => void handleCopy()}
          data-testid="copy-reset-credentials-btn"
          className="farabi-btn-secondary px-3 py-1.5 text-sm"
        >
          Kopyala
        </button>
        <button
          type="button"
          onClick={onClose}
          className="farabi-btn-primary px-3.5 py-1.5 text-sm font-bold"
        >
          Tamam, Kapat
        </button>
      </div>
    </>
  );
}
