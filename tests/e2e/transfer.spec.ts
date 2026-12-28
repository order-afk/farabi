import { createRequire } from "node:module";
import path from "node:path";
import { expect, test } from "./fixtures";

const SYNTHETIC_LIBRARIAN_USERNAME = "synthetic.librarian";
const SYNTHETIC_ASSISTANT_USERNAME = "synthetic.student.assistant";
const SYNTHETIC_DEV_PASSWORD =
  process.env.SEED_DEFAULT_PASSWORD ?? "FarabiDev2026!";
const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

interface WriteXlsxCell {
  value: string | number;
  type: StringConstructor | NumberConstructor;
}

type WriteXlsxFn = (
  rows: WriteXlsxCell[][],
  options: { sheet: string },
) => { toBuffer: () => Promise<Buffer> };

async function writeMebXlsx(rows: Array<Array<string | number>>): Promise<Buffer> {
  const apiRequire = createRequire(
    path.resolve(process.cwd(), "apps/farabi-api/package.json"),
  );
  const mod = apiRequire("write-excel-file/node") as
    | WriteXlsxFn
    | { default: WriteXlsxFn };
  const writeXlsxFile = typeof mod === "function" ? mod : mod.default;
  const header = ["Demirbaş No", "ISBN", "Eser Adı", "Yazar", "Yayınevi", "Yayın Yılı"];
  return writeXlsxFile(
    [header, ...rows].map((row) =>
      row.map((value) => ({ value, type: typeof value === "number" ? Number : String })),
    ),
    { sheet: "MEB Envanter" },
  ).toBuffer();
}

async function buildSampleMebXlsx(runId: string): Promise<Buffer> {
  const title = `E2E Çalışkan Öğretmen ${runId}`;
  const author = "Ömer Şimşek";

  return writeMebXlsx([
    [`E2E-TRF-${runId}-1`, "9780306406157", title, author, "İnkılap", 2024],
    ["", "9780306406157", title, author, "İnkılap", 2024],
  ]);
}

test.describe("FARABİ MEB 6-Column Excel & Offline Label PDF E2E", () => {
  test("a list imported again with ISBNs warns about doubled copies, and can update the titles only", async ({
    page,
  }) => {
    const runId = String(Date.now()).slice(-6);
    const title = `E2E Tekrar Yüklenen ${runId}`;
    const missing = `E2E Kayıtlı Olmayan ${runId}`;
    const upload = async (rows: Array<Array<string | number>>) => {
      await page.getByTestId("meb-file-input").setInputFiles({
        name: "meb.xlsx",
        mimeType: XLSX_MIME,
        buffer: await writeMebXlsx(rows),
      });
      await page.getByTestId("meb-preview-btn").click();
      await expect(page.getByTestId("meb-preview-summary")).toBeVisible();
    };

    await page.goto("/");
    await page.getByTestId("login-username").fill(SYNTHETIC_LIBRARIAN_USERNAME);
    await page.getByTestId("login-password").fill(SYNTHETIC_DEV_PASSWORD);
    await page.getByTestId("login-submit").click();
    await page.getByTestId("nav-transfer").click();
    await expect(page.getByTestId("meb-mode-add_copies")).toBeChecked();

    const warning = page.getByTestId("meb-existing-title-warning");
    await upload([["", "", title, "Ömer Şimşek", "", ""]]);
    await expect(warning).toHaveCount(0);
    await page.getByTestId("meb-commit-btn").click();
    await expect(page.getByTestId("meb-commit-success")).toContainText("1 nüsha eklendi");

    const withIsbns = [
      ["", "9789750719387", title, "Ömer Şimşek", "İnkılap", 2024],
      ["", "", missing, "Ömer Şimşek", "", ""],
    ];
    await upload(withIsbns);
    await expect(warning).toContainText("1 satır");

    await page.getByTestId("meb-mode-update_metadata_only").check();
    await expect(page.getByTestId("meb-preview-summary")).toHaveCount(0);
    await page.getByTestId("meb-preview-btn").click();
    await expect(page.getByTestId("meb-valid-count")).toHaveText("Eşleşen: 1");
    await expect(page.getByTestId("meb-warning-count")).toHaveText("Eşleşmeyen: 1");
    await expect(warning).toHaveCount(0);
    await page.getByTestId("meb-commit-btn").click();
    const success = page.getByTestId("meb-commit-success");
    await expect(success).toContainText("1 eserin eksik bilgileri tamamlandı");
    await expect(success).toContainText("yeni nüsha eklenmedi");
    await expect(success).toContainText("1 satır eşleşen eser bulunamadığı için");

    // One title with its ISBN and still one copy; the unknown title was not added.
    await page.getByTestId("nav-catalog").click();
    await page.getByTestId("catalog-search").fill(runId);
    await page.getByTestId("catalog-search-submit").click();
    await expect(page.getByTestId("material-detail-button")).toHaveCount(1);
    await page.getByTestId("material-detail-button").click();
    await expect(page.getByTestId("material-detail-title")).toHaveText(title);
    await expect(page.getByText("9789750719387")).toBeVisible();
    await expect(page.getByTestId("book-cover-school")).toHaveText("Farabi Anadolu Lisesi");
    await expect(page.getByText(/^FRB-\d{6}$/)).toHaveCount(1);
  });

  test("librarian previews & commits MEB Excel, exports .xlsx and downloads .pdf; student & assistant cannot see tab", async ({
    page,
  }) => {
    const runId = String(Date.now()).slice(-6);
    const xlsxBuffer = await buildSampleMebXlsx(runId);

    // 1. Login as synthetic librarian
    await page.goto("/");
    await page.getByTestId("login-username").fill(SYNTHETIC_LIBRARIAN_USERNAME);
    await page.getByTestId("login-password").fill(SYNTHETIC_DEV_PASSWORD);
    await page.getByTestId("login-submit").click();

    await expect(page.getByTestId("nav-librarian-mode")).toBeVisible();
    await expect(page.getByTestId("nav-transfer")).toBeVisible();

    // 2. Open Veri & Etiket tab
    await page.getByTestId("nav-transfer").click();
    await expect(page.getByTestId("meb-preview-btn")).toBeVisible();

    // 3. Upload dynamically generated 6-column .xlsx and preview
    await page.getByTestId("meb-file-input").setInputFiles({
      name: `meb-e2e-${runId}.xlsx`,
      mimeType: XLSX_MIME,
      buffer: xlsxBuffer,
    });
    await page.getByTestId("meb-preview-btn").click();

    await expect(page.getByTestId("meb-preview-summary")).toBeVisible();
    await expect(page.getByTestId("meb-valid-count")).toContainText(
      "Geçerli: 2",
    );
    await expect(page.getByTestId("meb-preview-table")).toContainText(
      `E2E Çalışkan Öğretmen ${runId}`,
    );

    // 4. Commit valid rows and verify Turkish success banner
    await page.getByTestId("meb-commit-btn").click();
    await expect(page.getByTestId("meb-commit-success")).toContainText(
      "2 nüsha eklendi",
    );
    await expect(page.getByTestId("meb-commit-success")).toContainText(
      "1 yeni eser",
    );

    // 5. Export MEB Excel (.xlsx) download check
    const xlsxDownloadPromise = page.waitForEvent("download");
    await page.getByTestId("meb-export-btn").click();
    const xlsxDownload = await xlsxDownloadPromise;
    expect(xlsxDownload.suggestedFilename()).toMatch(/\.xlsx$/i);

    // 6. Generate & download barcode/spine label PDF (.pdf)
    const pdfDownloadPromise = page.waitForEvent("download");
    await page.getByTestId("labels-pdf-btn").click();
    const pdfDownload = await pdfDownloadPromise;
    expect(pdfDownload.suggestedFilename()).toMatch(/\.pdf$/i);

    // 7. Student assistant must NOT see Veri & Etiket nav tab
    await page.getByTestId("logout-button").click();
    await expect(page.getByTestId("login-username")).toBeVisible();

    await page.getByTestId("login-username").fill(SYNTHETIC_ASSISTANT_USERNAME);
    await page.getByTestId("login-password").fill(SYNTHETIC_DEV_PASSWORD);
    await page.getByTestId("login-submit").click();
    await expect(page.getByTestId("nav-librarian-mode")).toBeVisible();
    await expect(page.getByTestId("nav-transfer")).toHaveCount(0);

    // 8. Student must NOT see Veri & Etiket nav tab
    await page.getByTestId("logout-button").click();
    await expect(page.getByTestId("login-tab-student")).toBeVisible();

    await page.getByTestId("login-tab-student").click();
    await page.getByTestId("login-school-number").fill("SYN-0901");
    await page.getByTestId("login-card-code").fill(
      process.env.SEED_STUDENT_CARD_CODE ?? "246810",
    );
    await page.getByTestId("login-submit").click();
    await expect(page.getByTestId("nav-student-mode")).toBeVisible();
    await expect(page.getByTestId("nav-transfer")).toHaveCount(0);
  });
});
