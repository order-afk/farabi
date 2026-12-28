import { createRequire } from "node:module";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

const SYNTHETIC_LIBRARIAN_USERNAME = "synthetic.librarian";
const SYNTHETIC_DEV_PASSWORD =
  process.env.SEED_DEFAULT_PASSWORD ?? "FarabiDev2026!";
const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

interface WriteXlsxCell {
  value: string;
  type: StringConstructor;
}

type WriteXlsxFn = (
  rows: WriteXlsxCell[][],
  options: { sheet: string },
) => { toBuffer: () => Promise<Buffer> };

async function buildStudentImportXlsx(
  headers: readonly string[],
  dataRows: readonly (readonly string[])[],
): Promise<Buffer> {
  const apiRequire = createRequire(
    path.resolve(process.cwd(), "apps/farabi-api/package.json"),
  );
  const mod = apiRequire("write-excel-file/node") as
    | WriteXlsxFn
    | { default: WriteXlsxFn };
  const writeXlsxFile = typeof mod === "function" ? mod : mod.default;

  const rows: WriteXlsxCell[][] = [
    headers.map((h) => ({ value: h, type: String })),
    ...dataRows.map((r) => r.map((cell) => ({ value: cell, type: String }))),
  ];

  return writeXlsxFile(rows, { sheet: "Öğrenci Listesi" }).toBuffer();
}

test.describe("FARABİ Student Library Card Workflow (PR 1) E2E", () => {
  test("imports e-Okul Excel, downloads A4 2x5 card PDF under strict CSP, confirms reprint warning, scans STD barcode at desk, and passes Axe", async ({
    page,
  }) => {
    const runId = String(Date.now()).slice(-6);
    const schoolNo = `9${runId}`;
    const fullName = `Zeynep Çağla ${runId}`;
    const grade = "11";
    const section = `K${runId.slice(-2)}`;
    const classSection = `${grade}/${section}`;

    // 1. Login as synthetic librarian and navigate to Öğrenciler
    await page.goto("/");
    await page.getByTestId("login-username").fill(SYNTHETIC_LIBRARIAN_USERNAME);
    await page.getByTestId("login-password").fill(SYNTHETIC_DEV_PASSWORD);
    await page.getByTestId("login-submit").click();

    await expect(page.getByTestId("nav-students")).toBeVisible();
    await page.getByTestId("nav-students").click();
    await expect(page.getByTestId("students-table")).toBeVisible();

    // 2. Upload flexible e-Okul Excel (Öğrenci No, Ad Soyad, Sınıf, Şube)
    await page.getByTestId("student-import-toggle").click();
    await expect(page.getByTestId("student-import-panel")).toBeVisible();

    const eokulBuffer = await buildStudentImportXlsx(
      ["Öğrenci No", "Ad Soyad", "Sınıf", "Şube"],
      [[schoolNo, fullName, grade, section]],
    );
    await page.getByTestId("student-import-file-input").setInputFiles({
      name: `eokul-${runId}.xlsx`,
      mimeType: XLSX_MIME,
      buffer: eokulBuffer,
    });
    await page.getByTestId("student-import-preview-btn").click();
    await expect(page.getByTestId("student-import-preview")).toBeVisible();
    await expect(page.getByTestId("student-import-count-create")).toContainText(
      "Yeni: 1",
    );

    await page.getByTestId("student-import-commit-btn").click();
    await expect(page.getByTestId("students-status")).toContainText(
      "1 yeni eklendi",
    );

    // 3. Issue & download A4 2x5 card PDF for the imported class (first issue, no reprint modal)
    const classSelect = page.getByTestId("students-cards-pdf-class-select");
    await expect(classSelect).toContainText(classSection);
    await classSelect.selectOption(classSection);

    const firstPdfDownload = page.waitForEvent("download");
    await page.getByTestId("issue-cards-pdf-btn").click();
    const pdf1 = await firstPdfDownload;
    expect(pdf1.suggestedFilename()).toMatch(
      /farabi-ogrenci-kart-kodlari-\d{4}-\d{2}-\d{2}\.pdf/i,
    );

    // Verify the card's barcode appears on the student row
    await page.getByTestId("students-search").fill(schoolNo);
    await page.getByTestId("students-search").press("Enter");
    const studentRow = page
      .getByTestId("students-table")
      .locator("tbody tr", { hasText: schoolNo });
    await expect(studentRow).toBeVisible();
    const barcodeBadge = studentRow.getByTestId("student-card-barcode-badge");
    await expect(barcodeBadge).toContainText(/STD\d{12}/);
    const readBarcode = async () =>
      /STD\d{12}/.exec((await barcodeBadge.textContent()) ?? "")![0];
    const firstBarcode = await readBarcode();

    // 4. Trigger single-student "Kartı Yenile & Bas" -> verify Turkish reprint confirmation dialog
    const reprintButton = studentRow.getByTestId("issue-card-btn");
    await expect(reprintButton).toHaveText("Kartı Yenile & Bas");
    await reprintButton.click();

    const reprintModal = page.getByTestId("reprint-confirm-modal");
    await expect(reprintModal).toBeVisible();
    await expect(reprintModal).toContainText("anında geçersiz olacak");

    // Run Axe WCAG AA audit while reprint confirmation modal is open
    const modalAxe = await new AxeBuilder({ page })
      .include('[data-testid="reprint-confirm-modal"]')
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      modalAxe.violations.flatMap((v) =>
        v.nodes.map((node) => `${v.id}: ${node.html}`),
      ),
    ).toEqual([]);

    const reprintPdfDownload = page.waitForEvent("download");
    await page.getByTestId("confirm-reprint-card-code-btn").click();
    const pdf2 = await reprintPdfDownload;
    expect(pdf2.suggestedFilename()).toMatch(/\.pdf$/i);
    await expect(reprintModal).toHaveCount(0);
    await expect(barcodeBadge).not.toContainText(firstBarcode);
    const newBarcode = await readBarcode();

    // Run Axe WCAG AA audit on StudentsPage main content region
    const pageAxe = await new AxeBuilder({ page })
      .include("main")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      pageAxe.violations.flatMap((v) =>
        v.nodes.map((node) => `${v.id}: ${node.html}`),
      ),
    ).toEqual([]);

    // 5. Scan the student card's barcode at the Circulation Desk via USB HID bursts
    const scan = async (barcode: string) => {
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });
      await page.keyboard.type(barcode, { delay: 15 });
      await page.keyboard.press("Enter");
    };
    await page.getByTestId("nav-circulation").click();
    await expect(page.getByTestId("desk-mode-checkout")).toBeVisible();

    // The replaced card no longer works
    await scan(firstBarcode);
    await expect(page.getByTestId("desk-feedback")).toContainText(
      "Bu öğrenci kartı geçerli değil",
    );
    await expect(page.getByTestId("desk-selected-student")).toHaveCount(0);

    await scan(newBarcode);
    await expect(page.getByTestId("desk-selected-student")).toBeVisible();
    await expect(page.getByTestId("desk-selected-student")).toContainText(
      schoolNo,
    );
    await expect(page.getByTestId("desk-selected-student")).toContainText(
      fullName,
    );
    // Focus stays ready on book barcode input for immediate next scan
    await expect(page.getByTestId("desk-copy-input")).toBeFocused();
  });
});
