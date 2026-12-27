export interface PageJumpResult {
  shouldNavigate: boolean;
  targetPage: number;
  displayValue: string;
}

export interface PaginationButtonStates {
  visible: boolean;
  safePage: number;
  safeTotal: number;
  firstDisabled: boolean;
  prevDisabled: boolean;
  nextDisabled: boolean;
  lastDisabled: boolean;
  jumpDisabled: boolean;
}

const STRICT_INT_PATTERN = /^[+-]?\d+$/;

/**
 * Clamps a 1-indexed page number into `[1, Math.max(1, totalPages)]`.
 */
export function clampPage(page: number, totalPages: number): number {
  const safeTotal =
    Number.isFinite(totalPages) && totalPages > 1 ? Math.trunc(totalPages) : 1;
  if (!Number.isFinite(page)) {
    return 1;
  }
  const truncated = Math.trunc(page);
  if (truncated < 1) {
    return 1;
  }
  if (truncated > safeTotal) {
    return safeTotal;
  }
  return truncated;
}

/**
 * Parses and clamps a user-entered jump-to-page string.
 * Empty or non-integer inputs are ignored and revert to `currentPage` without navigating.
 */
export function resolvePageJump(
  rawInput: string,
  currentPage: number,
  totalPages: number,
): PageJumpResult {
  const safeTotal =
    Number.isFinite(totalPages) && totalPages > 1 ? Math.trunc(totalPages) : 1;
  const safeCurrent = clampPage(currentPage, safeTotal);
  const trimmed = rawInput.trim();

  if (trimmed === "" || !STRICT_INT_PATTERN.test(trimmed)) {
    return {
      shouldNavigate: false,
      targetPage: safeCurrent,
      displayValue: String(safeCurrent),
    };
  }

  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed)) {
    return {
      shouldNavigate: false,
      targetPage: safeCurrent,
      displayValue: String(safeCurrent),
    };
  }

  const targetPage = clampPage(parsed, safeTotal);
  return {
    shouldNavigate: targetPage !== safeCurrent,
    targetPage,
    displayValue: String(targetPage),
  };
}

/**
 * Computes visibility and disabled states for First/Prev/Jump/Next/Last controls.
 */
export function getPaginationButtonStates(
  page: number,
  totalPages: number,
  disabled = false,
): PaginationButtonStates {
  const safeTotal =
    Number.isFinite(totalPages) && totalPages > 0 ? Math.trunc(totalPages) : 0;
  const visible = safeTotal > 1;
  const safePage = clampPage(page, safeTotal);

  return {
    visible,
    safePage,
    safeTotal,
    firstDisabled: disabled || !visible || safePage <= 1,
    prevDisabled: disabled || !visible || safePage <= 1,
    nextDisabled: disabled || !visible || safePage >= safeTotal,
    lastDisabled: disabled || !visible || safePage >= safeTotal,
    jumpDisabled: disabled || !visible,
  };
}

/**
 * Returns true when an error came from an aborted `fetch()` request.
 */
export function isAbortError(err: unknown): boolean {
  if (typeof DOMException !== "undefined" && err instanceof DOMException) {
    return err.name === "AbortError";
  }
  return err instanceof Error && err.name === "AbortError";
}
