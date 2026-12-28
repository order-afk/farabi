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

test.describe("FARABİ Read-Only Student Portal (Okuduklarım & Ödünç/Rezervasyonlarım) E2E", () => {
  test("shows read-only Okuduklarım and Ödünç & Rezervasyonlarım with zero write mutations and clean Turkish empty states", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/");
    await loginAsStudent(page);

    // 1. Default view is Okuduklarım (strictly read-only)
    const readPage = page.getByTestId("student-read-books-page");
    await expect(readPage).toBeVisible();
    await expect(
      page.getByTestId("student-read-books-list").or(
        page.getByTestId("student-read-books-empty"),
      ),
    ).toBeVisible();

    // Zero legacy write controls anywhere
    for (const removedTestId of [
      "reading-add-custom-book-btn",
      "edit-reading-goal-btn",
      "add-journal-note-btn",
      "update-progress-btn",
      "edit-reading-entry-btn",
      "student-material-shelf-select",
      "student-reserve-button",
      "change-password-button",
      "nav-my-library",
      "nav-my-card",
      "nav-browse",
    ]) {
      await expect(page.getByTestId(removedTestId)).toHaveCount(0);
    }
    await assertNoHorizontalOverflow(page, "Okuduklarım (Light 1366x768)");

    // 2. Ödünç & Rezervasyonlarım is strictly read-only (no renew/cancel/reserve buttons)
    await page.getByTestId("nav-my-loans").click();
    const loansPage = page.getByTestId("student-loans-page");
    await expect(loansPage).toBeVisible();
    await expect(
      page.getByTestId("student-loans-list").or(
        page.getByTestId("student-loans-empty"),
      ),
    ).toBeVisible();
    await expect(
      page.getByTestId("student-reservations-list").or(
        page.getByTestId("student-reservations-empty"),
      ),
    ).toBeVisible();

    await expect(
      loansPage.getByRole("button", { name: /Süre Uzat|İptal|Rezerve/i }),
    ).toHaveCount(0);
    await assertNoHorizontalOverflow(
      page,
      "Ödünç & Rezervasyonlarım (Light 1366x768)",
    );

    // 3. Dark theme + mobile 375x812 check
    await page.getByTestId("theme-toggle").click();
    await page.getByTestId("surface-night").click();
    await page.keyboard.press("Escape");
    await assertNoHorizontalOverflow(
      page,
      "Ödünç & Rezervasyonlarım (Dark 1366x768)",
    );

    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.getByTestId("student-bottom-nav")).toBeVisible();
    await assertNoHorizontalOverflow(
      page,
      "Ödünç & Rezervasyonlarım (Dark 375x812)",
    );
    await page.getByTestId("bottom-nav-read-books").click();
    await expect(readPage).toBeVisible();
    await assertNoHorizontalOverflow(page, "Okuduklarım (Dark 375x812)");
  });
});
