import { loginAsStaff } from "./auth-helpers";
import { expect, test, type Page } from "./fixtures";

const ISBN = "9789750719387";

async function createTitle(page: Page, title: string) {
  await page.goto("/");
  await loginAsStaff(page, "synthetic.librarian");
  await page.getByTestId("nav-catalog").click();
  await page.getByTestId("new-material-button").click();
  await page.getByTestId("material-title-input").fill(title);
  await page.getByTestId("material-author-input").fill("YAZAR YOK");
  await page.getByTestId("create-material-submit").click();
  await expect(page.getByTestId("material-detail-title")).toHaveText(title);
}

/** A USB scanner: keys faster than any typist, and Enter at the end. */
async function scan(page: Page, code: string) {
  await page.keyboard.type(code, { delay: 5 });
  await page.keyboard.press("Enter");
}

test("a librarian corrects a title, and scans the ISBN it lacked", async ({ page }) => {
  const runId = String(Date.now()).slice(-6);
  await createTitle(page, `E2E Hatlı Kitap ${runId}`);
  const open = page.getByTestId("edit-material-button");
  const dialog = page.getByRole("dialog", { name: "Eser Bilgilerini Düzenle" });
  const save = dialog.getByRole("button", { name: "Kaydet" });

  await open.click();
  await expect(dialog.getByLabel("Kitap Başlığı")).toHaveValue(`E2E Hatlı Kitap ${runId}`);
  await expect(save).toBeDisabled();

  // Right after opening: the ISBN goes into its field, not to the lookup behind the dialog.
  let lookups = 0;
  await page.route("**/api/v1/barcode/lookup", async (route) => {
    lookups += 1;
    await route.continue();
  });
  await scan(page, ISBN);
  await expect(dialog.getByLabel("ISBN (İsteğe bağlı)")).toHaveValue(ISBN);
  expect(lookups).toBe(0);

  // Into the field itself: the Enter of the scanner does not save yet.
  await dialog.getByLabel("ISBN (İsteğe bağlı)").fill("");
  await scan(page, ISBN);
  await expect(dialog.getByLabel("ISBN (İsteğe bağlı)")).toHaveValue(ISBN);
  await expect(dialog).toBeVisible();

  await dialog.getByLabel("Kitap Başlığı").fill(`E2E Hatalı Kitap ${runId}`);
  await dialog.getByLabel("Yazar").fill("");
  await dialog.getByLabel("Basım Yılı").fill("2011");
  await dialog.getByLabel("Materyal Türü").selectOption("reference");
  await expect(dialog.getByLabel("Ödünç verilebilir")).not.toBeChecked();
  const request = page.waitForRequest((req) => req.method() === "PATCH");
  await save.click();
  expect((await request).postDataJSON()).toEqual({
    title: `E2E Hatalı Kitap ${runId}`,
    author: null,
    isbn: ISBN,
    publicationYear: 2011,
    materialType: "reference",
    isLoanable: false,
  });

  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
  await expect(page.getByTestId("material-action-success")).toHaveText(
    "Eser bilgileri güncellendi.",
  );
  await expect(page.getByTestId("material-detail-title")).toHaveText(
    `E2E Hatalı Kitap ${runId}`,
  );
  await page.reload();
  await page.getByTestId("nav-catalog").click();
  await page.getByTestId("catalog-search").fill(`Hatalı Kitap ${runId}`);
  await page.getByTestId("catalog-search-submit").click();
  await expect(page.getByTestId("material-detail-button")).toHaveCount(1);
  await page.getByTestId("material-detail-button").click();
  await expect(page.getByText("Yazar belirtilmemiş")).toBeVisible();
  await expect(page.getByText(ISBN)).toBeVisible();
  await expect(page.getByText("(2011)")).toBeVisible();
  await expect(page.getByText("Ödünç Verilmez")).toBeVisible();
});

test("a wrong ISBN is explained without losing what was typed", async ({ page }) => {
  const runId = String(Date.now()).slice(-6);
  await createTitle(page, `E2E ISBN Hatası ${runId}`);
  await page.getByTestId("edit-material-button").click();
  const dialog = page.getByRole("dialog", { name: "Eser Bilgilerini Düzenle" });
  await dialog.getByLabel("Yayınevi").fill("Sentetik Yayın");
  await dialog.getByLabel("ISBN (İsteğe bağlı)").fill("9789750719388");
  await dialog.getByRole("button", { name: "Kaydet" }).click();
  await expect(dialog.getByRole("alert")).toContainText("ISBN");
  await expect(dialog.getByLabel("Yayınevi")).toHaveValue("Sentetik Yayın");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Sentetik Yayın")).toHaveCount(0);
});

test("a teacher sees the title but cannot correct it", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("login-tab-teacher").click();
  await page.getByTestId("login-username").fill("synthetic.teacher");
  await page.getByTestId("login-password").fill(
    process.env.SEED_DEFAULT_PASSWORD ?? "FarabiDev2026!",
  );
  await page.getByTestId("login-submit").click();
  await page.getByTestId("material-detail-button").first().click();
  await expect(page.getByTestId("material-detail-title")).toBeVisible();
  await expect(page.getByTestId("edit-material-button")).toHaveCount(0);
});
