import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import {
  loginRequestSchema,
  studentCardLoginRequestSchema,
  type AuthUser,
  type LoginSchoolOption,
} from "@farabi/shared";
import {
  fetchLoginSchools,
  loginWithPassword,
  loginWithStudentCard,
  type SessionEndReason,
} from "../lib/auth-client";
import { FarabiMarkIcon } from "./Icons";
import { FarabiWelcomeBook } from "./FarabiWelcomeBook";
import { ThemeToggle } from "./ThemeToggle";

type LoginTabId = "staff" | "teacher" | "student";

const LOGIN_TABS: ReadonlyArray<{
  readonly id: LoginTabId;
  readonly label: string;
  readonly tabDomId: string;
  readonly panelDomId: string;
  readonly description: string;
}> = [
  {
    id: "staff",
    label: "Görevli",
    tabDomId: "login-tab-staff",
    panelDomId: "login-panel-staff",
    description:
      "Okul yöneticisi, kütüphaneci ve görevli öğrenci hesapları buradan giriş yapar.",
  },
  {
    id: "teacher",
    label: "Öğretmen",
    tabDomId: "login-tab-teacher",
    panelDomId: "login-panel-teacher",
    description: "Öğretmen hesabınızla kullanıcı adı ve şifrenizi girin.",
  },
  {
    id: "student",
    label: "Öğrenci",
    tabDomId: "login-tab-student",
    panelDomId: "login-panel-student",
    description:
      "Okul numaranız ve kütüphane kartınızdaki 6 haneli kart kodunuzla giriş yapın.",
  },
];

interface LoginPageProps {
  onLoginSuccess: (user: AuthUser) => void;
  onOpenKiosk?: (schoolCode: string) => Promise<void>;
  /** Why the user was signed out without asking for it. */
  sessionEndReason?: SessionEndReason | null;
  /** The previous session could not be closed on the server. */
  logoutFailure?: {
    readonly blockedKiosk: boolean;
    readonly onRetry: () => Promise<void>;
  } | null;
}

export function LoginPage({
  onLoginSuccess,
  onOpenKiosk,
  sessionEndReason = null,
  logoutFailure,
}: LoginPageProps) {
  const [activeTab, setActiveTab] = useState<LoginTabId>("staff");
  const tabRefs = useRef<Partial<Record<LoginTabId, HTMLButtonElement | null>>>({});
  const [retryingLogout, setRetryingLogout] = useState(false);

  // Staff / Teacher password login state
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Student card-code login state
  const [schools, setSchools] = useState<LoginSchoolOption[]>([]);
  const [studentSchoolCode, setStudentSchoolCode] = useState("");
  const [schoolNumber, setSchoolNumber] = useState("");
  const [cardCode, setCardCode] = useState("");

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [kioskSchoolCode, setKioskSchoolCode] = useState(() => {
    try {
      return (
        window.localStorage.getItem("farabi_last_kiosk_school") ||
        "DZC-FARABI-AL"
      );
    } catch {
      return "DZC-FARABI-AL";
    }
  });

  useEffect(() => {
    let active = true;
    void fetchLoginSchools().then((loaded) => {
      if (!active) return;
      setSchools(loaded);
      if (loaded.length === 1) {
        setStudentSchoolCode(loaded[0]!.code);
      } else if (loaded.length > 1) {
        setStudentSchoolCode((prev) =>
          prev && loaded.some((s) => s.code === prev) ? prev : loaded[0]!.code,
        );
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const selectTab = (nextTab: LoginTabId, focus = false) => {
    if (submitting) return;
    setActiveTab(nextTab);
    setErrorMessage(null);
    if (focus) {
      tabRefs.current[nextTab]?.focus();
    }
  };

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % LOGIN_TABS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + LOGIN_TABS.length) % LOGIN_TABS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = LOGIN_TABS.length - 1;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      selectTab(LOGIN_TABS[nextIndex]!.id, true);
    }
  };

  const handleRetryLogout = async () => {
    setRetryingLogout(true);
    try {
      await logoutFailure?.onRetry();
    } finally {
      setRetryingLogout(false);
    }
  };

  const handlePasswordSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const loginScope = activeTab === "teacher" ? "teacher" : "staff";
    const parsed = loginRequestSchema.safeParse({
      username,
      password,
      loginScope,
    });

    if (!parsed.success) {
      setErrorMessage(
        parsed.error.issues[0]?.message ??
          "Lütfen kullanıcı adı ve şifre alanlarını kontrol edin.",
      );
      return;
    }

    setSubmitting(true);
    try {
      const user = await loginWithPassword(parsed.data);
      onLoginSuccess(user);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Kullanıcı adı veya şifre hatalı.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleStudentSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const requiresSchoolSelector = schools.length > 1;
    const parsed = studentCardLoginRequestSchema.safeParse({
      schoolNumber,
      cardCode,
      ...(requiresSchoolSelector && studentSchoolCode
        ? { schoolCode: studentSchoolCode }
        : {}),
    });

    if (!parsed.success) {
      setErrorMessage(
        parsed.error.issues[0]?.message ??
          "Lütfen okul numarası ve 6 haneli kart kodunu kontrol edin.",
      );
      return;
    }

    setSubmitting(true);
    try {
      const user = await loginWithStudentCard(parsed.data);
      onLoginSuccess(user);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Okul numarası veya kart kodu hatalı.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const currentTabMeta =
    LOGIN_TABS.find((t) => t.id === activeTab) ?? LOGIN_TABS[0]!;
  const showMultiSchoolSelect = schools.length > 1;

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{
        backgroundColor: "var(--farabi-bg)",
        color: "var(--farabi-text)",
      }}
    >
      <header
        className="h-14 border-b px-4 sm:px-6 flex items-center justify-between gap-3"
        style={{
          backgroundColor: "var(--farabi-surface)",
          borderColor: "var(--farabi-border)",
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="shrink-0"
            style={{ color: "var(--farabi-primary)" }}
          >
            <FarabiMarkIcon width={22} height={22} />
          </span>
          <span className="text-sm font-bold tracking-tight truncate">
            FARABİ
          </span>
          <span
            className="hidden sm:inline text-xs truncate"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            • Kütüphane Platformu
          </span>
        </div>
        <ThemeToggle compact />
      </header>

      <main className="flex-1 flex items-start lg:items-center justify-center px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
        <div className="w-full max-w-6xl xl:max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 xl:gap-12 items-start lg:items-center min-w-0">
          <div className="order-2 lg:order-1 lg:col-span-7 min-w-0">
            <FarabiWelcomeBook />
          </div>

          <section
            aria-labelledby="login-heading"
            className="farabi-sheet order-1 lg:order-2 lg:col-span-5 w-full max-w-md mx-auto lg:max-w-none p-6 sm:p-8 lg:p-9 min-w-0"
          >
            <div
              className="mb-5 pb-4 border-b"
              style={{ borderColor: "var(--farabi-border)" }}
            >
              <div className="flex items-center gap-3 mb-3">
                <span
                  className="inline-flex h-10 w-10 items-center justify-center rounded-md border shrink-0"
                  style={{
                    backgroundColor: "var(--farabi-surface-subtle)",
                    borderColor: "var(--farabi-border)",
                    color: "var(--farabi-primary)",
                  }}
                >
                  <FarabiMarkIcon width={24} height={24} />
                </span>
                <span
                  className="rounded px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider"
                  style={{
                    backgroundColor: "var(--farabi-gold-soft)",
                    color: "var(--farabi-gold-text)",
                  }}
                >
                  Okul Kütüphanesi
                </span>
              </div>
              <h1
                id="login-heading"
                className="font-editorial text-xl sm:text-2xl font-bold tracking-tight"
                style={{ color: "var(--farabi-text)" }}
              >
                FARABİ — Bilgiyle Geleceğe
              </h1>
              <p
                className="mt-1 text-sm"
                style={{ color: "var(--farabi-text-muted)" }}
              >
                Okul Kütüphanesi Yönetim ve Öğrenci Platformu
              </p>
            </div>

            {sessionEndReason === "user_changed" && !logoutFailure && (
              <div
                role="alert"
                data-testid="user-changed-notice"
                className="mb-4 rounded border px-3 py-2.5 text-sm space-y-1"
                style={{
                  backgroundColor: "var(--farabi-gold-soft)",
                  borderColor: "var(--farabi-gold)",
                  color: "var(--farabi-gold-text)",
                }}
              >
                <p className="font-bold">
                  Bu tarayıcıda başka bir kullanıcı giriş yaptı.
                </p>
                <p>
                  Önceki kullanıcının ekranı kapatıldı; son işlemi
                  kaydedilmemiş olabilir. Buradan giriş yaparsanız diğer
                  sekmedeki kullanıcının ekranı kapanır.
                </p>
              </div>
            )}

            {sessionEndReason === "expired" && !logoutFailure && (
              <div
                role="alert"
                data-testid="session-expired-notice"
                className="mb-4 rounded border px-3 py-2.5 text-sm space-y-1"
                style={{
                  backgroundColor: "var(--farabi-gold-soft)",
                  borderColor: "var(--farabi-gold)",
                  color: "var(--farabi-gold-text)",
                }}
              >
                <p className="font-bold">Oturumunuzun süresi doldu.</p>
                <p>
                  Devam etmek için yeniden giriş yapın. Son işleminiz
                  kaydedilmemiş olabilir; girişten sonra kontrol edin.
                </p>
              </div>
            )}

            {logoutFailure && (
              <div
                role="alert"
                data-testid="logout-warning"
                className="mb-4 rounded border px-3 py-2.5 text-sm space-y-2"
                style={{
                  backgroundColor: "var(--farabi-gold-soft)",
                  borderColor: "var(--farabi-gold)",
                  color: "var(--farabi-gold-text)",
                }}
              >
                <p className="font-bold">
                  {logoutFailure.blockedKiosk
                    ? "Önceki oturum kapatılamadığı için kiosk açılmadı."
                    : "Çıkış işlemi sunucuda tamamlanamadı."}
                </p>
                <p>
                  Önceki oturum sunucuda hâlâ açık olabilir. Bilgisayarın
                  başından ayrılmadan önce bağlantıyı kontrol edip tekrar
                  deneyin.
                </p>
                <button
                  type="button"
                  onClick={() => void handleRetryLogout()}
                  disabled={retryingLogout}
                  data-testid="logout-retry"
                  className="farabi-btn-secondary px-3 py-1.5 text-xs"
                >
                  {retryingLogout ? "Deneniyor..." : "Çıkışı Tekrar Dene"}
                </button>
              </div>
            )}

            {/* 3 Role Login Tabs */}
            <div
              role="tablist"
              aria-label="Giriş Türü"
              className="grid grid-cols-3 border-b mb-4"
              style={{ borderColor: "var(--farabi-border)" }}
            >
              {LOGIN_TABS.map((tab, index) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    ref={(el) => {
                      tabRefs.current[tab.id] = el;
                    }}
                    id={tab.tabDomId}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-controls={tab.panelDomId}
                    tabIndex={selected ? 0 : -1}
                    data-testid={`login-tab-${tab.id}`}
                    onClick={() => selectTab(tab.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, index)}
                    className="relative px-2 py-2.5 text-sm font-semibold text-center cursor-pointer whitespace-nowrap min-h-[44px]"
                    style={{
                      color: selected
                        ? "var(--farabi-primary-text)"
                        : "var(--farabi-text-muted)",
                      backgroundColor: selected
                        ? "var(--farabi-primary-soft)"
                        : "transparent",
                      borderBottom: selected
                        ? "3px solid var(--farabi-primary)"
                        : "3px solid transparent",
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {errorMessage !== null && (
              <div
                role="alert"
                aria-live="assertive"
                data-testid="login-error"
                className="mb-4 rounded border px-3 py-2.5 text-sm font-medium"
                style={{
                  backgroundColor: "var(--farabi-danger-soft)",
                  borderColor: "var(--farabi-danger)",
                  color: "var(--farabi-danger-text)",
                }}
              >
                {errorMessage}
              </div>
            )}

            <div
              id={currentTabMeta.panelDomId}
              role="tabpanel"
              aria-labelledby={currentTabMeta.tabDomId}
              data-testid={`login-panel-${activeTab}`}
            >
              <p
                className="text-xs mb-4"
                style={{ color: "var(--farabi-text-muted)" }}
              >
                {currentTabMeta.description}
              </p>

              {activeTab === "student" ? (
                <form onSubmit={handleStudentSubmit} className="space-y-4">
                  {showMultiSchoolSelect && (
                    <div>
                      <label
                        htmlFor="student-school-code"
                        className="block text-sm font-semibold mb-1.5"
                      >
                        Okul
                      </label>
                      <select
                        id="student-school-code"
                        name="schoolCode"
                        required
                        value={studentSchoolCode}
                        onChange={(e) => setStudentSchoolCode(e.target.value)}
                        disabled={submitting}
                        data-testid="login-student-school"
                        className="farabi-input w-full px-3 py-2 text-base"
                      >
                        {schools.map((school) => (
                          <option key={school.code} value={school.code}>
                            {school.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="student-school-number"
                      className="block text-sm font-semibold mb-1.5"
                    >
                      Okul No
                    </label>
                    <input
                      id="student-school-number"
                      name="schoolNumber"
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      autoCapitalize="characters"
                      autoCorrect="off"
                      enterKeyHint="next"
                      required
                      value={schoolNumber}
                      onChange={(e) => setSchoolNumber(e.target.value)}
                      disabled={submitting}
                      data-testid="login-school-number"
                      className="farabi-input w-full px-3 py-2 text-base"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="student-card-code"
                      className="block text-sm font-semibold mb-1.5"
                    >
                      Kart Kodu
                    </label>
                    <input
                      id="student-card-code"
                      name="cardCode"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      autoComplete="off"
                      spellCheck={false}
                      enterKeyHint="done"
                      placeholder="6 haneli kod"
                      required
                      value={cardCode}
                      onChange={(e) =>
                        setCardCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                      }
                      disabled={submitting}
                      data-testid="login-card-code"
                      className="farabi-input w-full px-3 py-2 text-base font-mono tabular-nums tracking-widest"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    data-testid="login-submit"
                    className="farabi-btn-primary w-full px-4 py-2.5 text-base"
                  >
                    {submitting ? "Giriş Yapılıyor..." : "Giriş Yap"}
                  </button>
                </form>
              ) : (
                <form onSubmit={handlePasswordSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="username"
                      className="block text-sm font-semibold mb-1.5"
                    >
                      Kullanıcı Adı
                    </label>
                    <input
                      id="username"
                      name="username"
                      type="text"
                      autoComplete="username"
                      spellCheck={false}
                      autoCapitalize="none"
                      autoCorrect="off"
                      enterKeyHint="next"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      disabled={submitting}
                      data-testid="login-username"
                      className="farabi-input w-full px-3 py-2 text-base"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="current-password"
                        className="block text-sm font-semibold"
                      >
                        Şifre
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={
                          showPassword ? "Şifreyi gizle" : "Şifreyi göster"
                        }
                        className="text-xs font-medium underline cursor-pointer"
                        style={{ color: "var(--farabi-text-muted)" }}
                      >
                        {showPassword ? "Şifreyi Gizle" : "Şifreyi Göster"}
                      </button>
                    </div>
                    <input
                      id="current-password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      enterKeyHint="done"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={submitting}
                      data-testid="login-password"
                      className="farabi-input w-full px-3 py-2 text-base"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    data-testid="login-submit"
                    className="farabi-btn-primary w-full px-4 py-2.5 text-base"
                  >
                    {submitting ? "Giriş Yapılıyor..." : "Giriş Yap"}
                  </button>
                </form>
              )}
            </div>

            {onOpenKiosk && (
              <div
                className="mt-4 pt-4 border-t space-y-2 text-center"
                style={{ borderColor: "var(--farabi-border)" }}
              >
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={kioskSchoolCode}
                    onChange={(e) =>
                      setKioskSchoolCode(e.target.value.toUpperCase())
                    }
                    aria-label="Kiosk okul kodu"
                    placeholder="DZC-FARABI-AL"
                    data-testid="kiosk-school-code-input"
                    className="farabi-input w-36 px-2.5 py-2 text-xs font-mono tabular-nums uppercase shrink-0"
                  />
                  <button
                    type="button"
                    data-testid="open-kiosk-btn"
                    onClick={() => {
                      const code = kioskSchoolCode.trim() || "DZC-FARABI-AL";
                      void onOpenKiosk(code);
                    }}
                    className="farabi-btn-secondary flex-1 px-3 py-2 text-xs"
                  >
                    Teneffüs Raf Bulucu (Kiosk)
                  </button>
                </div>
                <p
                  className="text-[11px]"
                  style={{ color: "var(--farabi-text-muted)" }}
                >
                  Giriş yapmadan kitap ve raf konumu arayın.
                </p>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
