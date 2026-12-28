import { expect, test, type Page } from "./fixtures";
import { loginAsStudent } from "./auth-helpers";

test.use({
  viewport: { width: 375, height: 812 },
  hasTouch: true,
});

async function assertNoHorizontalOverflow(page: Page, screenLabel: string) {
  const dimensions = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    dimensions.scrollWidth,
    `Horizontal overflow detected on ${screenLabel}`,
  ).toBeLessThanOrEqual(dimensions.innerWidth);
}

async function setMobileTheme(page: Page, target: "light" | "dark") {
  await page.getByTestId("account-menu-button").click();
  await expect(page.getByTestId("account-menu-popover")).toBeVisible();
  const themeToggle = page.getByTestId("theme-toggle");
  await expect(themeToggle).toBeVisible();
  const currentTheme = await page.evaluate(
    () => document.documentElement.dataset.theme,
  );
  if (currentTheme !== target) {
    await themeToggle.click();
    await page
      .getByTestId(target === "dark" ? "surface-night" : "surface-paper")
      .click();
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.dataset.theme),
      )
      .toBe(target);
  }
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("account-menu-popover")).toHaveCount(0);
}

test.describe("FARABİ Read-Only Student Mobile-First UI E2E", () => {
  test("student 375x812 displays 3 read-only views with >=44px bottom nav targets, zero write controls, and zero overflow in Light & Dark", async ({
    page,
  }) => {
    await page.goto("/");
    await loginAsStudent(page);
    await expect(page.getByTestId("student-bottom-nav")).toBeVisible();

    // 1. Staff/legacy controls & password change must NOT exist in the DOM
    await expect(page.getByTestId("nav-students")).toHaveCount(0);
    await expect(page.getByTestId("nav-circulation")).toHaveCount(0);
    await expect(page.getByTestId("nav-transfer")).toHaveCount(0);
    await expect(page.getByTestId("barcode-input")).toHaveCount(0);
    await expect(page.getByTestId("change-password-button")).toHaveCount(0);

    // 2. Verify all 3 bottom nav touch targets are >= 44px tall and grid-cols-3
    await expect(page.getByTestId("student-bottom-nav")).toHaveClass(
      /grid-cols-3/,
    );
    for (const navTestId of [
      "bottom-nav-read-books",
      "bottom-nav-my-loans",
      "bottom-nav-popular-books",
    ]) {
      const navBox = await page.getByTestId(navTestId).boundingBox();
      expect(navBox, `${navTestId} must render`).not.toBeNull();
      expect(
        navBox!.height,
        `${navTestId} touch target must be >= 44px`,
      ).toBeGreaterThanOrEqual(44);
    }

    // Account menu also must not show change-password-button
    await page.getByTestId("account-menu-button").click();
    await expect(page.getByTestId("account-menu-popover")).toBeVisible();
    await expect(page.getByTestId("change-password-button")).toHaveCount(0);
    await page.keyboard.press("Escape");

    // 3. Light Mode pass across all 3 read-only student screens
    await expect(page.getByTestId("student-read-books-page")).toBeVisible();
    await assertNoHorizontalOverflow(page, "Okuduklarım (Light 375x812)");

    await page.getByTestId("bottom-nav-my-loans").click();
    await expect(page.getByTestId("student-loans-page")).toBeVisible();
    await assertNoHorizontalOverflow(
      page,
      "Ödünç & Rezervasyonlarım (Light 375x812)",
    );

    await page.getByTestId("bottom-nav-popular-books").click();
    await expect(page.getByTestId("student-popular-books-page")).toBeVisible();
    await assertNoHorizontalOverflow(
      page,
      "Okulda Popüler Kitaplar (Light 375x812)",
    );

    // 4. Switch to Dark Mode and verify all 3 screens again
    await setMobileTheme(page, "dark");

    await assertNoHorizontalOverflow(
      page,
      "Okulda Popüler Kitaplar (Dark 375x812)",
    );

    await page.getByTestId("bottom-nav-my-loans").click();
    await expect(page.getByTestId("student-loans-page")).toBeVisible();
    await assertNoHorizontalOverflow(
      page,
      "Ödünç & Rezervasyonlarım (Dark 375x812)",
    );

    await page.getByTestId("bottom-nav-read-books").click();
    await expect(page.getByTestId("student-read-books-page")).toBeVisible();
    await assertNoHorizontalOverflow(page, "Okuduklarım (Dark 375x812)");
  });
});
