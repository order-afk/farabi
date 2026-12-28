import { expect, test, type Page } from "./fixtures";
import { loginAsStudent } from "./auth-helpers";

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    dims.scrollWidth,
    `Horizontal overflow detected on ${label}`,
  ).toBeLessThanOrEqual(dims.innerWidth);
}

test.describe("FARABİ Read-Only Popular Books (Okulda Popüler Kitaplar) E2E", () => {
  test("displays school-scoped popular books with zero PII and zero social/write controls in Light & Dark", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/");
    await loginAsStudent(page);

    await page.getByTestId("nav-popular-books").click();
    const popularPage = page.getByTestId("student-popular-books-page");
    await expect(popularPage).toBeVisible();

    // No social opt-in, follow, personal-book, or reserve controls
    await expect(page.getByTestId("social-optin-card")).toHaveCount(0);
    await expect(page.getByTestId("student-social-panel")).toHaveCount(0);
    await expect(page.getByTestId("reading-add-custom-book-btn")).toHaveCount(0);
    await expect(page.getByTestId("student-reserve-button")).toHaveCount(0);
    await expect(page.getByTestId("change-password-button")).toHaveCount(0);

    // Either popular list or calm Turkish empty state is rendered with zero student PII
    const list = page.getByTestId("student-popular-books-list");
    const empty = page.getByTestId("student-popular-books-empty");
    await expect(list.or(empty)).toBeVisible();

    const pageText = (await popularPage.textContent()) ?? "";
    expect(pageText).not.toContain("SYN-0901");
    expect(pageText).not.toContain("SYN-1002");
    expect(pageText).not.toContain("frb_card_");

    await assertNoHorizontalOverflow(page, "popular-desktop-light");

    await page.getByTestId("theme-toggle").click();
    await page.getByTestId("surface-night").click();
    await page.keyboard.press("Escape");
    await assertNoHorizontalOverflow(page, "popular-desktop-dark");

    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.getByTestId("student-bottom-nav")).toBeVisible();
    await assertNoHorizontalOverflow(page, "popular-mobile-dark");
  });
});
