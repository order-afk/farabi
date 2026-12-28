import { expect, test } from "./fixtures";
import { DEFAULT_E2E_PASSWORD, loginAsStaff } from "./auth-helpers";

const SYNTHETIC_LIBRARIAN_USERNAME = "synthetic.librarian";

test.describe("FARABİ End-of-Term Clearance E2E", () => {
  test("librarian views & exports the clearance report", async ({
    page,
  }) => {
    // 1. Login as librarian
    await page.goto("/");
    await loginAsStaff(page, SYNTHETIC_LIBRARIAN_USERNAME, DEFAULT_E2E_PASSWORD);
    await expect(page.getByTestId("nav-librarian-mode")).toBeVisible();

    // 2. Reports -> End-of-Term Clearance Report tab + .xlsx export
    await page.getByTestId("nav-reports").click();
    await page.getByTestId("reports-tab-clearance").click();
    await expect(page.getByTestId("clearance-report-section")).toBeVisible();
    await expect(page.getByTestId("clearance-summary-grid")).toBeVisible();
    await expect(page.getByTestId("clearance-only-pending-toggle")).toBeChecked();

    await page.getByTestId("clearance-only-pending-toggle").uncheck();
    await expect(page.getByTestId("clearance-report-table")).toBeVisible();
    await page.getByTestId("clearance-only-pending-toggle").check();

    const clearanceDownloadPromise = page.waitForEvent("download");
    await page.getByTestId("clearance-export-btn").click();
    const clearanceDownload = await clearanceDownloadPromise;
    expect(clearanceDownload.suggestedFilename()).toMatch(
      /^farabi-ilisik-kesme-\d{4}-\d{2}-\d{2}\.xlsx$/,
    );
  });
});
