import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  getPaginationButtonStates,
  resolvePageJump,
} from "../lib/pagination";

export interface PaginationControlsProps {
  /** 1-indexed active page number. */
  page: number;
  /** Total number of available pages. Controls hide cleanly when <= 1. */
  totalPages: number;
  /** Callback invoked with the validated, clamped 1-indexed destination page. */
  onPageChange: (nextPage: number) => void;
  /** Disables navigation controls (e.g. while a page fetch is in flight). */
  disabled?: boolean;
  /** Optional summary text displayed alongside navigation (still shown when totalPages <= 1). */
  summary?: string;
  /** Accessible name for the `<nav>` landmark. */
  ariaLabel?: string;
  /** Stable test identifier for Playwright E2E tests. */
  testId?: string;
  /** Optional extra classes for container spacing/print visibility. */
  className?: string;
}

const NAV_BUTTON_CLASS =
  "farabi-btn-secondary inline-flex items-center justify-center gap-1 rounded px-2 sm:px-2.5 py-1.5 sm:py-1 text-xs font-semibold cursor-pointer min-h-[38px] min-w-[34px] sm:min-h-[30px] sm:min-w-0 whitespace-nowrap";

export function PaginationControls({
  page,
  totalPages,
  onPageChange,
  disabled = false,
  summary,
  ariaLabel = "Sayfalama",
  testId = "pagination-controls",
  className = "",
}: PaginationControlsProps) {
  const states = getPaginationButtonStates(page, totalPages, disabled);
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [draftPage, setDraftPage] = useState<string>(() =>
    String(states.safePage),
  );

  useEffect(() => {
    setDraftPage(String(states.safePage));
  }, [states.safePage, states.safeTotal]);

  if (!states.visible) {
    if (!summary) {
      return null;
    }
    return (
      <div
        className={`flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums ${className}`.trim()}
      >
        <span style={{ color: "var(--farabi-text-muted)" }}>{summary}</span>
      </div>
    );
  }

  const handleJumpSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (states.jumpDisabled) {
      return;
    }
    const result = resolvePageJump(
      draftPage,
      states.safePage,
      states.safeTotal,
    );
    setDraftPage(result.displayValue);
    if (inputRef.current && inputRef.current.value !== result.displayValue) {
      inputRef.current.value = result.displayValue;
    }
    if (result.shouldNavigate) {
      onPageChange(result.targetPage);
    }
  };

  const handleInputBlur = () => {
    const trimmed = draftPage.trim();
    if (trimmed === "" || !/^[+-]?\d+$/.test(trimmed)) {
      const fallback = String(states.safePage);
      setDraftPage(fallback);
      if (inputRef.current) {
        inputRef.current.value = fallback;
      }
    }
  };

  return (
    <nav
      aria-label={ariaLabel}
      data-testid={testId}
      className={`flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums no-print ${className}`.trim()}
    >
      {summary && (
        <span
          className="text-xs whitespace-nowrap"
          style={{ color: "var(--farabi-text-muted)" }}
        >
          {summary}
        </span>
      )}

      <div
        className={`flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 ${summary ? "flex-1 sm:flex-initial sm:justify-end" : "w-full"}`}
      >
        <div className="flex items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            disabled={states.firstDisabled}
            onClick={() => onPageChange(1)}
            aria-label="İlk sayfa"
            data-testid="pagination-first"
            className={NAV_BUTTON_CLASS}
          >
            <span aria-hidden="true">«</span>
            <span className="hidden sm:inline">İlk sayfa</span>
          </button>
          <button
            type="button"
            disabled={states.prevDisabled}
            onClick={() => onPageChange(states.safePage - 1)}
            aria-label="Önceki"
            data-testid="pagination-prev"
            className={NAV_BUTTON_CLASS}
          >
            <span aria-hidden="true">‹</span>
            <span className="hidden sm:inline">Önceki</span>
          </button>
        </div>

        <form
          onSubmit={handleJumpSubmit}
          noValidate
          className="flex flex-wrap items-center justify-center gap-1 sm:gap-1.5"
        >
          <span
            data-testid="pagination-status"
            className="text-xs font-medium whitespace-nowrap tabular-nums"
            style={{ color: "var(--farabi-text-muted)" }}
          >
            Sayfa {states.safePage} / {states.safeTotal}
          </span>
          <label htmlFor={inputId} className="sr-only">
            Sayfa numarasına git
          </label>
          <input
            ref={inputRef}
            id={inputId}
            name="page"
            type="number"
            min={1}
            max={states.safeTotal}
            step={1}
            inputMode="numeric"
            enterKeyHint="go"
            autoComplete="off"
            disabled={states.jumpDisabled}
            value={draftPage}
            onChange={(event) => setDraftPage(event.target.value)}
            onBlur={handleInputBlur}
            data-testid="pagination-jump-input"
            className="farabi-input w-12 sm:w-16 rounded px-1.5 sm:px-2 py-1 text-center text-xs font-semibold tabular-nums min-h-[38px] sm:min-h-[30px]"
          />
          <button
            type="submit"
            disabled={states.jumpDisabled}
            data-testid="pagination-jump-submit"
            aria-label="Sayfaya git"
            className="farabi-btn-secondary inline-flex items-center justify-center rounded px-2 sm:px-2.5 py-1.5 sm:py-1 text-xs font-semibold cursor-pointer min-h-[38px] sm:min-h-[30px] whitespace-nowrap"
          >
            Git
          </button>
        </form>

        <div className="flex items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            disabled={states.nextDisabled}
            onClick={() => onPageChange(states.safePage + 1)}
            aria-label="Sonraki"
            data-testid="pagination-next"
            className={NAV_BUTTON_CLASS}
          >
            <span className="hidden sm:inline">Sonraki</span>
            <span aria-hidden="true">›</span>
          </button>
          <button
            type="button"
            disabled={states.lastDisabled}
            onClick={() => onPageChange(states.safeTotal)}
            aria-label="Son sayfa"
            data-testid="pagination-last"
            className={NAV_BUTTON_CLASS}
          >
            <span className="hidden sm:inline">Son sayfa</span>
            <span aria-hidden="true">»</span>
          </button>
        </div>
      </div>
    </nav>
  );
}
