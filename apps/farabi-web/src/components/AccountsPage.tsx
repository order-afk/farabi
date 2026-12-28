import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import type {
  CreateTeacherInput,
  TeacherAccountDto,
  TeacherAccountsListQuery,
} from "@farabi/shared";
import { formatApiError } from "../lib/api-client";
import { CreateAccountDialog } from "./CreateAccountDialog";
import { DeactivateAccountDialog } from "./DeactivateAccountDialog";
import type { IssuedLogin } from "./OneTimeCredentials";
import { PaginationControls } from "./PaginationControls";
import { ResetPasswordDialog } from "./ResetPasswordDialog";

const PAGE_SIZE = 25;

type Account = Pick<
  TeacherAccountDto,
  "userId" | "fullName" | "username" | "isActive"
>;

interface AccountsPageProps<T extends Account> {
  /** For the test ids: "teacher" and "teachers". */
  ids: { one: string; many: string };
  texts: {
    heading: string;
    description: string;
    newButton: string;
    searchLabel: string;
    loading: string;
    noMatch: string;
    empty: string;
    paginationLabel: string;
    total: (count: number) => string;
    createTitle: string;
    issuedTitle: string;
    resetTitle: string;
    deactivateTitle: string;
    /** What else ends besides the login, as the end of a sentence. */
    deactivateConsequence: string;
  };
  /** The one column that differs from page to page. */
  column: { header: string; render: (account: T) => ReactNode };
  /** The signed-in user cannot close or reset their own account here. */
  ownUserId?: string;
  createFields?: ReactNode;
  list: (query: TeacherAccountsListQuery) => Promise<{
    items: T[];
    meta: { total: number; totalPages: number };
  }>;
  create: (
    input: CreateTeacherInput,
  ) => Promise<IssuedLogin & { fullName: string }>;
  setActive: (userId: string, isActive: boolean) => Promise<unknown>;
  resetPassword: (userId: string) => Promise<IssuedLogin>;
}

/**
 * Login accounts of one kind: search, open, close and reset the password. `list` must keep its
 * identity between renders, because the list is loaded again when it changes.
 */
export function AccountsPage<T extends Account>({
  ids,
  texts,
  column,
  ownUserId,
  createFields,
  list,
  create,
  setActive,
  resetPassword,
}: AccountsPageProps<T>) {
  const [accounts, setAccounts] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [statusFilter, setStatusFilter] =
    useState<TeacherAccountsListQuery["isActive"]>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [deactivating, setDeactivating] = useState<T | null>(null);
  const [resetting, setResetting] = useState<T | null>(null);
  const [reactivatingId, setReactivatingId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const latestLoadRef = useRef(0);

  const load = useCallback(async () => {
    latestLoadRef.current += 1;
    const loadId = latestLoadRef.current;
    setLoading(true);
    try {
      const response = await list({
        page,
        limit: PAGE_SIZE,
        q: appliedQuery || undefined,
        isActive: statusFilter,
      });
      if (loadId !== latestLoadRef.current) return;
      setAccounts(response.items);
      setTotal(response.meta.total);
      setTotalPages(response.meta.totalPages);
      if (page > 1 && page > response.meta.totalPages) {
        // The last row of the last page has just left the filtered list.
        setPage(Math.max(1, response.meta.totalPages));
      }
    } catch (err) {
      if (loadId !== latestLoadRef.current) return;
      setError(formatApiError(err, "Liste yüklenemedi."));
    } finally {
      if (loadId === latestLoadRef.current) setLoading(false);
    }
  }, [list, page, appliedQuery, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const clearMessages = () => {
    setError(null);
    setNotice(null);
  };

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearMessages();
    setPage(1);
    setAppliedQuery(searchInput.trim());
  };

  const handleReactivate = async (account: T) => {
    if (reactivatingId) {
      return;
    }
    clearMessages();
    setReactivatingId(account.userId);
    try {
      await setActive(account.userId, true);
      setNotice(
        `${account.fullName} hesabı yeniden etkinleştirildi. Önceki parolasıyla giriş yapabilir.`,
      );
      await load();
    } catch (err) {
      setError(formatApiError(err, "Hesap etkinleştirilemedi."));
    } finally {
      setReactivatingId(null);
    }
  };

  return (
    <section aria-label={texts.heading} className="space-y-4">
      <div
        className="flex flex-wrap items-start justify-between gap-3 border-b pb-3"
        style={{ borderColor: "var(--farabi-border)" }}
      >
        <div>
          <h1 className="text-xl font-bold font-editorial tracking-tight">
            {texts.heading}
          </h1>
          <p
            className="text-sm mt-0.5"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            {texts.description}
          </p>
        </div>
        <button
          type="button"
          data-testid={`new-${ids.one}-button`}
          onClick={() => {
            clearMessages();
            setCreating(true);
          }}
          className="farabi-btn-primary px-3.5 py-1.5 text-sm font-bold no-print"
        >
          {texts.newButton}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded border p-3 text-sm"
          style={{
            backgroundColor: "var(--farabi-danger-soft)",
            borderColor: "var(--farabi-danger)",
            color: "var(--farabi-danger-text)",
          }}
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          data-testid={`${ids.many}-status`}
          className="rounded border p-3 text-sm"
          style={{
            backgroundColor: "var(--farabi-teal-soft)",
            borderColor: "var(--farabi-teal)",
            color: "var(--farabi-teal-text)",
          }}
        >
          {notice}
        </div>
      )}

      <form
        onSubmit={handleSearch}
        className="flex flex-wrap items-center gap-2 no-print"
      >
        <input
          ref={searchRef}
          type="search"
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          maxLength={200}
          placeholder="Ad soyad veya kullanıcı adı..."
          aria-label={texts.searchLabel}
          data-testid={`${ids.many}-search`}
          className="farabi-input min-w-0 flex-1 basis-48 px-3 py-1.5 text-sm"
        />
        <select
          aria-label="Hesap durumu"
          data-testid={`${ids.many}-status-filter`}
          value={statusFilter}
          onChange={(event) => {
            clearMessages();
            setPage(1);
            setStatusFilter(
              event.target.value as TeacherAccountsListQuery["isActive"],
            );
          }}
          className="farabi-input px-2.5 py-1.5 text-sm"
        >
          <option value="all">Tümü</option>
          <option value="true">Aktif</option>
          <option value="false">Pasif</option>
        </select>
        <button
          type="submit"
          className="farabi-btn-primary px-3.5 py-1.5 text-sm"
        >
          Ara
        </button>
      </form>

      <div className="farabi-sheet overflow-x-auto">
        <table
          data-testid={`${ids.many}-table`}
          aria-busy={loading}
          className="w-full text-left text-sm border-collapse"
        >
          <thead>
            <tr
              className="border-b text-xs uppercase tracking-wider"
              style={{
                backgroundColor: "var(--farabi-surface-subtle)",
                borderColor: "var(--farabi-border)",
                color: "var(--farabi-text-muted)",
              }}
            >
              <th className="px-3 py-2.5 font-bold">Ad Soyad</th>
              <th className="px-3 py-2.5 font-bold">Kullanıcı Adı</th>
              <th className="px-3 py-2.5 font-bold">{column.header}</th>
              <th className="px-3 py-2.5 font-bold">Durum</th>
              <th className="px-3 py-2.5 font-bold text-right no-print">
                İşlem
              </th>
            </tr>
          </thead>
          <tbody>
            {accounts.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="px-3 py-5 text-center text-sm"
                  style={{ color: "var(--farabi-text-muted)" }}
                >
                  {loading
                    ? texts.loading
                    : appliedQuery || statusFilter !== "all"
                      ? texts.noMatch
                      : texts.empty}
                </td>
              </tr>
            ) : (
              accounts.map((account) => (
                <tr
                  key={account.userId}
                  className="border-t"
                  style={{ borderColor: "var(--farabi-border)" }}
                >
                  <td className="px-3 py-2.5 font-semibold">
                    {account.fullName}
                    {account.userId === ownUserId && " (siz)"}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs">
                    {account.username}
                  </td>
                  <td className="px-3 py-2.5 tabular-nums">
                    {column.render(account)}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className="rounded px-2 py-0.5 text-xs font-semibold"
                      style={
                        account.isActive
                          ? {
                              backgroundColor: "var(--farabi-teal-soft)",
                              color: "var(--farabi-teal-text)",
                            }
                          : {
                              backgroundColor: "var(--farabi-gold-soft)",
                              color: "var(--farabi-gold-text)",
                            }
                      }
                    >
                      {account.isActive ? "Aktif" : "Pasif"}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap no-print">
                    {account.userId === ownUserId ? null : account.isActive ? (
                      <span className="inline-flex gap-2">
                        <button
                          type="button"
                          aria-label={`Parola Sıfırla: ${account.fullName}`}
                          onClick={() => {
                            clearMessages();
                            setResetting(account);
                          }}
                          className="farabi-btn-secondary px-2.5 py-1 text-xs"
                        >
                          Parola Sıfırla
                        </button>
                        <button
                          type="button"
                          aria-label={`Pasife Al: ${account.fullName}`}
                          onClick={() => {
                            clearMessages();
                            setDeactivating(account);
                          }}
                          className="farabi-btn-secondary px-2.5 py-1 text-xs"
                        >
                          Pasife Al
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Yeniden Etkinleştir: ${account.fullName}`}
                        disabled={reactivatingId !== null}
                        onClick={() => void handleReactivate(account)}
                        className="farabi-btn-secondary px-2.5 py-1 text-xs"
                      >
                        Yeniden Etkinleştir
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <PaginationControls
        page={page}
        totalPages={totalPages}
        onPageChange={setPage}
        disabled={loading}
        summary={texts.total(total)}
        ariaLabel={texts.paginationLabel}
      />

      {creating && (
        <CreateAccountDialog
          title={texts.createTitle}
          issuedTitle={texts.issuedTitle}
          testId={`create-${ids.one}-dialog`}
          create={create}
          onCancel={() => setCreating(false)}
          onCreated={(fullName) => {
            setNotice(`${fullName} için hesap oluşturuldu.`);
            void load();
          }}
          onClose={() => setCreating(false)}
        >
          {createFields}
        </CreateAccountDialog>
      )}
      {resetting && (
        <ResetPasswordDialog
          title={texts.resetTitle}
          issuedTitle={texts.issuedTitle}
          testId={`reset-${ids.one}-password-dialog`}
          account={resetting}
          reset={() => resetPassword(resetting.userId)}
          onClose={() => setResetting(null)}
        />
      )}
      {deactivating && (
        <DeactivateAccountDialog
          title={texts.deactivateTitle}
          consequence={texts.deactivateConsequence}
          testId={`deactivate-${ids.one}-dialog`}
          account={deactivating}
          deactivate={() => setActive(deactivating.userId, false)}
          returnFocusRef={searchRef}
          onCancel={() => setDeactivating(null)}
          onDeactivated={() => {
            setNotice(`${deactivating.fullName} hesabı pasife alındı.`);
            setDeactivating(null);
            void load();
          }}
        />
      )}
    </section>
  );
}
