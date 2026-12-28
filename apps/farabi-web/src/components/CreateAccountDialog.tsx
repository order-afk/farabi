import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import type { CreateTeacherInput } from "@farabi/shared";
import { formatApiError } from "../lib/api-client";
import { ModalDialog } from "./ModalDialog";
import { OneTimeCredentials, type IssuedLogin } from "./OneTimeCredentials";

interface CreateAccountDialogProps {
  title: string;
  issuedTitle: string;
  testId: string;
  create: (
    input: CreateTeacherInput,
  ) => Promise<IssuedLogin & { fullName: string }>;
  /** Fields that only this kind of account has. */
  children?: ReactNode;
  onCancel: () => void;
  /** The account exists; the dialog stays open to show its password. */
  onCreated: (fullName: string) => void;
  onClose: () => void;
}

export function CreateAccountDialog({
  title,
  issuedTitle,
  testId,
  create,
  children,
  onCancel,
  onCreated,
  onClose,
}: CreateAccountDialogProps) {
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<IssuedLogin | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const account = await create({ fullName, username });
      setCreated(account);
      onCreated(account.fullName);
    } catch (err) {
      setError(formatApiError(err, "Hesap oluşturulamadı."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      labelledBy="create-account-title"
      onClose={onCancel}
      // The password is shown only once: Escape must not throw it away.
      busy={saving || created !== null}
      testId={testId}
    >
      <h2 id="create-account-title" className="text-base font-bold">
        {created ? issuedTitle : title}
      </h2>

      {created ? (
        <OneTimeCredentials issued={created} onClose={onClose} />
      ) : (
        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="space-y-3"
        >
          <div className="space-y-1">
            <label
              htmlFor="new-account-name"
              className="block text-sm font-semibold"
            >
              Ad Soyad
            </label>
            <input
              ref={nameRef}
              id="new-account-name"
              type="text"
              required
              minLength={2}
              maxLength={120}
              autoComplete="off"
              value={fullName}
              readOnly={saving}
              onChange={(event) => setFullName(event.target.value)}
              className="farabi-input w-full px-3 py-1.5 text-sm"
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="new-account-username"
              className="block text-sm font-semibold"
            >
              Kullanıcı Adı
            </label>
            <input
              id="new-account-username"
              type="text"
              required
              minLength={3}
              maxLength={64}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby="new-account-username-hint"
              value={username}
              readOnly={saving}
              onChange={(event) => setUsername(event.target.value)}
              className="farabi-input w-full px-3 py-1.5 text-sm"
            />
            <p
              id="new-account-username-hint"
              className="text-xs"
              style={{ color: "var(--farabi-text-muted)" }}
            >
              Girişte kullanılır, sonradan değiştirilemez. Örneğin ad.soyad;
              Türkçe harf, boşluk ve T.C. kimlik numarası kullanmayın.
            </p>
          </div>
          {children}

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
              disabled={saving}
              className="farabi-btn-primary px-3.5 py-1.5 text-sm font-bold"
            >
              {saving ? "Oluşturuluyor..." : "Hesap Oluştur"}
            </button>
          </div>
        </form>
      )}
    </ModalDialog>
  );
}
