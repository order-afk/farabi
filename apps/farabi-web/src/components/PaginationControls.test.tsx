import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  clampPage,
  getPaginationButtonStates,
  isAbortError,
  resolvePageJump,
} from "../lib/pagination";
import { PaginationControls } from "./PaginationControls";

function extractTagByTestId(html: string, testId: string): string {
  const match = new RegExp(
    `<[^>]*data-testid="${testId}"[^>]*>`,
    "i",
  ).exec(html);
  if (!match) {
    throw new Error(`Element with data-testid="${testId}" not found in HTML`);
  }
  return match[0];
}

describe("pagination helpers", () => {
  it("clamps pages within [1, totalPages] including shrinking totals", () => {
    expect(clampPage(0, 10)).toBe(1);
    expect(clampPage(-4, 10)).toBe(1);
    expect(clampPage(1, 10)).toBe(1);
    expect(clampPage(7, 10)).toBe(7);
    expect(clampPage(15, 10)).toBe(10);
    expect(clampPage(5, 3)).toBe(3);
    expect(clampPage(3, 0)).toBe(1);
    expect(clampPage(Number.NaN, 10)).toBe(1);
  });

  it("computes button disabled states for first, middle, last, loading, and single-page states", () => {
    expect(getPaginationButtonStates(1, 1)).toMatchObject({
      visible: false,
      firstDisabled: true,
      prevDisabled: true,
      nextDisabled: true,
      lastDisabled: true,
      jumpDisabled: true,
    });

    expect(getPaginationButtonStates(1, 0)).toMatchObject({
      visible: false,
    });

    expect(getPaginationButtonStates(1, 58)).toEqual({
      visible: true,
      safePage: 1,
      safeTotal: 58,
      firstDisabled: true,
      prevDisabled: true,
      nextDisabled: false,
      lastDisabled: false,
      jumpDisabled: false,
    });

    expect(getPaginationButtonStates(29, 58)).toEqual({
      visible: true,
      safePage: 29,
      safeTotal: 58,
      firstDisabled: false,
      prevDisabled: false,
      nextDisabled: false,
      lastDisabled: false,
      jumpDisabled: false,
    });

    expect(getPaginationButtonStates(58, 58)).toEqual({
      visible: true,
      safePage: 58,
      safeTotal: 58,
      firstDisabled: false,
      prevDisabled: false,
      nextDisabled: true,
      lastDisabled: true,
      jumpDisabled: false,
    });

    expect(getPaginationButtonStates(29, 58, true)).toMatchObject({
      visible: true,
      firstDisabled: true,
      prevDisabled: true,
      nextDisabled: true,
      lastDisabled: true,
      jumpDisabled: true,
    });
  });

  it("resolves valid, same-page, out-of-range, and empty/non-numeric jump inputs", () => {
    // Valid jumps
    expect(resolvePageJump("12", 1, 58)).toEqual({
      shouldNavigate: true,
      targetPage: 12,
      displayValue: "12",
    });
    expect(resolvePageJump(" 58 ", 1, 58)).toEqual({
      shouldNavigate: true,
      targetPage: 58,
      displayValue: "58",
    });

    // Submitting active page does not re-trigger navigation
    expect(resolvePageJump("12", 12, 58)).toEqual({
      shouldNavigate: false,
      targetPage: 12,
      displayValue: "12",
    });

    // Out-of-range clamping (< 1 -> 1, > totalPages -> totalPages)
    expect(resolvePageJump("0", 5, 58)).toEqual({
      shouldNavigate: true,
      targetPage: 1,
      displayValue: "1",
    });
    expect(resolvePageJump("-10", 5, 58)).toEqual({
      shouldNavigate: true,
      targetPage: 1,
      displayValue: "1",
    });
    expect(resolvePageJump("999", 5, 58)).toEqual({
      shouldNavigate: true,
      targetPage: 58,
      displayValue: "58",
    });
    // Out-of-range clamping to the already active boundary does not fire a redundant request
    expect(resolvePageJump("0", 1, 58)).toEqual({
      shouldNavigate: false,
      targetPage: 1,
      displayValue: "1",
    });
    expect(resolvePageJump("999", 58, 58)).toEqual({
      shouldNavigate: false,
      targetPage: 58,
      displayValue: "58",
    });

    // Empty and non-numeric inputs are ignored and revert to current page
    for (const invalid of ["", "   ", "abc", "12.5", "1e2", "3a", "--2"]) {
      expect(resolvePageJump(invalid, 7, 58)).toEqual({
        shouldNavigate: false,
        targetPage: 7,
        displayValue: "7",
      });
    }
  });

  it("detects AbortError instances accurately", () => {
    const abortErr = new Error("The operation was aborted.");
    abortErr.name = "AbortError";
    expect(isAbortError(abortErr)).toBe(true);
    expect(isAbortError(new Error("Network failure"))).toBe(false);
    expect(isAbortError("AbortError")).toBe(false);
  });
});

describe("PaginationControls rendering", () => {
  it("hides navigation controls cleanly when totalPages <= 1", () => {
    expect(
      renderToStaticMarkup(
        <PaginationControls
          page={1}
          totalPages={0}
          onPageChange={vi.fn()}
        />,
      ),
    ).toBe("");

    expect(
      renderToStaticMarkup(
        <PaginationControls
          page={1}
          totalPages={1}
          onPageChange={vi.fn()}
        />,
      ),
    ).toBe("");

    const withSummary = renderToStaticMarkup(
      <PaginationControls
        page={1}
        totalPages={1}
        summary="Toplam 12 öğrenci"
        onPageChange={vi.fn()}
      />,
    );
    expect(withSummary).toContain("Toplam 12 öğrenci");
    expect(withSummary).not.toContain('data-testid="pagination-controls"');
    expect(withSummary).not.toContain("<nav");
  });

  it("disables First and Previous on page 1 and enables Next and Last", () => {
    const html = renderToStaticMarkup(
      <PaginationControls
        page={1}
        totalPages={58}
        onPageChange={vi.fn()}
        ariaLabel="Katalog sayfalama"
      />,
    );

    expect(html).toContain('aria-label="Katalog sayfalama"');
    expect(html).toContain("Sayfa 1 / 58");

    expect(extractTagByTestId(html, "pagination-first")).toContain("disabled");
    expect(extractTagByTestId(html, "pagination-prev")).toContain("disabled");
    expect(extractTagByTestId(html, "pagination-next")).not.toContain(
      "disabled",
    );
    expect(extractTagByTestId(html, "pagination-last")).not.toContain(
      "disabled",
    );

    const inputTag = extractTagByTestId(html, "pagination-jump-input");
    expect(inputTag).toContain('min="1"');
    expect(inputTag).toContain('max="58"');
    expect(inputTag).toContain('inputMode="numeric"');
    expect(inputTag).toContain('value="1"');
    expect(html).toContain("Sayfa numarasına git");
    expect(html).toContain(">Git</button>");
  });

  it("enables all four navigation buttons on a middle page", () => {
    const html = renderToStaticMarkup(
      <PaginationControls page={29} totalPages={58} onPageChange={vi.fn()} />,
    );

    expect(html).toContain("Sayfa 29 / 58");
    expect(extractTagByTestId(html, "pagination-first")).not.toContain(
      "disabled",
    );
    expect(extractTagByTestId(html, "pagination-prev")).not.toContain(
      "disabled",
    );
    expect(extractTagByTestId(html, "pagination-next")).not.toContain(
      "disabled",
    );
    expect(extractTagByTestId(html, "pagination-last")).not.toContain(
      "disabled",
    );
  });

  it("disables Next and Last on the last page and enables First and Previous", () => {
    const html = renderToStaticMarkup(
      <PaginationControls page={58} totalPages={58} onPageChange={vi.fn()} />,
    );

    expect(html).toContain("Sayfa 58 / 58");
    expect(extractTagByTestId(html, "pagination-first")).not.toContain(
      "disabled",
    );
    expect(extractTagByTestId(html, "pagination-prev")).not.toContain(
      "disabled",
    );
    expect(extractTagByTestId(html, "pagination-next")).toContain("disabled");
    expect(extractTagByTestId(html, "pagination-last")).toContain("disabled");
  });

  it("disables all interactive controls while disabled={true}", () => {
    const html = renderToStaticMarkup(
      <PaginationControls
        page={10}
        totalPages={58}
        disabled
        onPageChange={vi.fn()}
      />,
    );

    expect(extractTagByTestId(html, "pagination-first")).toContain("disabled");
    expect(extractTagByTestId(html, "pagination-prev")).toContain("disabled");
    expect(extractTagByTestId(html, "pagination-next")).toContain("disabled");
    expect(extractTagByTestId(html, "pagination-last")).toContain("disabled");
    expect(extractTagByTestId(html, "pagination-jump-input")).toContain(
      "disabled",
    );
    expect(extractTagByTestId(html, "pagination-jump-submit")).toContain(
      "disabled",
    );
  });
});
