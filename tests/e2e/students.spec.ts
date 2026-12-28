import { expect, test } from "./fixtures";

const SYNTHETIC_LIBRARIAN_USERNAME = "synthetic.librarian";
const SYNTHETIC_ASSISTANT_USERNAME = "synthetic.student.assistant";
const SYNTHETIC_DEV_PASSWORD =
  process.env.SEED_DEFAULT_PASSWORD ?? "FarabiDev2026!";

test.describe("FARABİ Student Registry & Digital Library Card E2E", () => {
  test("librarian creates student, issues card, downloads card PDF, revokes card; student and assistant cannot see tab", async ({
    page,
  }) => {
    const runId = String(Date.now()).slice(-6);
    const schoolNumber = `E2E-${runId}`;
    const fullName = `Ayşe Çelik ${runId}`;

    // 1. Login as synthetic librarian
    await page.goto("/");
    await page.getByTestId("login-username").fill(SYNTHETIC_LIBRARIAN_USERNAME);
    await page.getByTestId("login-password").fill(SYNTHETIC_DEV_PASSWORD);
    await page.getByTestId("login-submit").click();

    await expect(page.getByTestId("nav-librarian-mode")).toBeVisible();
    await expect(page.getByTestId("nav-students")).toBeVisible();

    // 2. Open Öğrenciler tab
    await page.getByTestId("nav-students").click();
    await expect(page.getByTestId("students-table")).toBeVisible();

    // 3. Create new unique student with Turkish characters
    await page.getByTestId("student-create-toggle").click();
    await page.getByTestId("student-school-number-input").fill(schoolNumber);
    await page.getByTestId("student-fullname-input").fill(fullName);
    await page.getByTestId("student-grade-input").fill("10");
    await page.getByTestId("student-section-input").fill("A");
    await page.getByTestId("student-create-submit").click();

    await expect(page.getByTestId("students-status")).toContainText(fullName);

    // Narrow table to our newly created student: by name, typed in capitals, then by number
    await page
      .getByTestId("students-search")
      .fill(fullName.toLocaleUpperCase("tr-TR"));
    await page.getByTestId("students-search").press("Enter");
    await expect(page.getByTestId("students-table").locator("tbody tr")).toHaveCount(1);
    await expect(page.getByTestId("students-table")).toContainText(schoolNumber);
    await page.getByTestId("students-search").fill(schoolNumber);
    await page.getByTestId("students-search").press("Enter");

    const studentRow = page
      .getByTestId("students-table")
      .locator("tbody tr", { hasText: schoolNumber });
    await expect(studentRow).toBeVisible();
    await expect(studentRow).toContainText(fullName);
    await expect(studentRow).toContainText("Kart Yok / İptal");

    // 4. Print the card: a PDF with barcode and login code
    const pdfDownloadPromise = page.waitForEvent("download");
    await expect(studentRow.getByTestId("issue-card-btn")).toHaveText("Kart Bas");
    await studentRow.getByTestId("issue-card-btn").click();
    const pdfDownload = await pdfDownloadPromise;
    expect(pdfDownload.suggestedFilename()).toMatch(/\.pdf$/i);
    await expect(studentRow).toContainText("Aktif Kart");
    await expect(
      studentRow.getByTestId("student-card-barcode-badge"),
    ).toContainText(/STD\d{12}/);

    // 5. Students have no password, so the menu offers no reset
    await studentRow.getByTestId("student-row-actions-btn").click();
    const menu = page.getByTestId("student-row-actions-menu");
    await expect(menu.getByRole("menuitem")).toHaveText([
      "Kartı İptal Et",
      "Düzenle / Pasife Al",
    ]);

    // 6. Cancel the card and verify status reverts to Kart Yok / İptal
    await page.getByTestId("revoke-card-btn").click();
    await expect(page.getByTestId("students-status")).toContainText(
      "iptal edildi",
    );
    await expect(studentRow).toContainText("Kart Yok / İptal");
    await expect(
      studentRow.getByTestId("student-card-barcode-badge"),
    ).toHaveCount(0);

    // 7. RBAC check: student_assistant must NOT see Öğrenciler tab
    await page.getByTestId("logout-button").click();
    await expect(page.getByTestId("login-username")).toBeVisible();

    await page.getByTestId("login-username").fill(SYNTHETIC_ASSISTANT_USERNAME);
    await page.getByTestId("login-password").fill(SYNTHETIC_DEV_PASSWORD);
    await page.getByTestId("login-submit").click();
    await expect(page.getByTestId("nav-librarian-mode")).toBeVisible();
    await expect(page.getByTestId("nav-students")).toHaveCount(0);

    // 8. RBAC check: student must NOT see Öğrenciler tab
    await page.getByTestId("logout-button").click();
    await expect(page.getByTestId("login-tab-student")).toBeVisible();

    await page.getByTestId("login-tab-student").click();
    await page.getByTestId("login-school-number").fill("SYN-0901");
    await page.getByTestId("login-card-code").fill(
      process.env.SEED_STUDENT_CARD_CODE ?? "246810",
    );
    await page.getByTestId("login-submit").click();
    await expect(page.getByTestId("nav-student-mode")).toBeVisible();
    await expect(page.getByTestId("nav-students")).toHaveCount(0);
  });
});
