import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "./fixtures";

const PASSWORD = process.env.SEED_DEFAULT_PASSWORD ?? "FarabiDev2026!";
const DESKTOP = { width: 1366, height: 768 };
const PHONE = { width: 375, height: 812 };

async function login(page: Page, username: string, viewport = DESKTOP) {
  await page.setViewportSize(viewport);
  await page.goto("/");
  await page.getByTestId("login-username").fill(username);
  await page.getByTestId("login-password").fill(PASSWORD);
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId("login-submit")).toHaveCount(0);
}

/** The button that prints a new card for a synthetic student who has one, so that it asks first. */
async function reprintButton(page: Page): Promise<Locator> {
  await page.getByTestId("students-search").fill("SYN-1002");
  await page.getByTestId("students-search").press("Enter");
  const rows = page.getByTestId("students-table").locator("tbody tr");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("SYN-1002");
  return rows.getByTestId("issue-card-btn");
}

const focusIsInside = (dialog: Locator) =>
  dialog.evaluate((el) => el.contains(document.activeElement));

/** Identifies the focused element by its position, so equal-looking buttons differ. */
const focusPosition = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("*")].indexOf(document.activeElement!),
  );

/** Opens the dialog from the keyboard and checks everything that every dialog has to do. */
async function checkDialog(
  page: Page,
  options: { name: string; trigger: Locator; returnsTo?: Locator },
) {
  const { name, trigger, returnsTo = trigger } = options;
  const dialog = page.getByRole("dialog", { name, exact: true });

  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect.poll(() => focusIsInside(dialog)).toBe(true);

  // The Enter at the end of a USB scan must not press a button of the dialog.
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();

  await page.keyboard.press("Tab");
  const first = await focusPosition(page);
  let stops = 0;
  do {
    expect(await focusIsInside(dialog), `Tab stop ${stops} is inside`).toBe(true);
    await page.keyboard.press("Tab");
    stops += 1;
  } while ((await focusPosition(page)) !== first && stops < 40);
  expect(stops, "Tab goes around inside the dialog").toBeLessThan(40);
  await page.keyboard.press("Shift+Tab");
  expect(await focusIsInside(dialog)).toBe(true);
  if (stops > 1) expect(await focusPosition(page)).not.toBe(first);
  await page.keyboard.press("Tab");
  expect(await focusPosition(page)).toBe(first);

  const { violations } = await new AxeBuilder({ page })
    .include('[role="dialog"][aria-modal="true"]')
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(
    violations.flatMap((v) => v.nodes.map((node) => `${v.id}: ${node.html}`)),
  ).toEqual([]);

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(returnsTo).toBeFocused();
}

test.describe("Every modal dialog takes, keeps and returns the keyboard focus", () => {
  test("camera scanner, opened from the desk and the catalog", async ({ page }) => {
    await login(page, "synthetic.librarian");
    await page.getByTestId("nav-circulation").click();
    await page.getByTestId("desk-student-input").fill("SYN-0901");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("desk-selected-student")).toBeVisible();
    await checkDialog(page, {
      name: "Ödünç Nüsha Barkodu Okut",
      trigger: page.getByTestId("desk-checkout-camera-button"),
    });
    // Escape belonged to the dialog alone: on the desk it would have cleared the student.
    await expect(page.getByTestId("desk-selected-student")).toBeVisible();

    await page.getByTestId("nav-catalog").click();
    await checkDialog(page, {
      name: "Hızlı Barkod / ISBN Okut",
      trigger: page.getByTestId("barcode-camera-button"),
    });
  });

  test("closing a loan as lost", async ({ page }) => {
    await login(page, "synthetic.librarian");
    // A loan of its own; the other specs may have none open at this moment.
    const assetCode = `DLG-${String(Date.now()).slice(-6)}`;
    await page.getByTestId("nav-catalog").click();
    await page.getByTestId("new-material-button").click();
    await page.getByTestId("material-title-input").fill("Sentetik Odak Ödüncü");
    await page.getByTestId("material-author-input").fill("Sentetik Yazar");
    await page.getByTestId("create-material-submit").click();
    await page.getByTestId("copy-asset-input").fill(assetCode);
    await page.getByTestId("add-copy-submit").click();
    await expect(page.getByTestId("copies-table")).toContainText(assetCode);
    await page.getByTestId("nav-circulation").click();
    await page.getByTestId("desk-student-input").fill("SYN-1002");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("desk-selected-student")).toBeVisible();
    await page.keyboard.type(assetCode);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("desk-feedback")).toContainText("Ödünç verildi");

    await page.getByTestId("nav-loans").click();
    await page.getByTestId("loans-search").fill(assetCode);
    // The rows are replaced when the answer arrives; before that the button may still go away.
    const found = page.waitForResponse((res) => res.url().includes(`q=${assetCode}`));
    await page.getByTestId("loans-search-submit").click();
    await found;
    await expect(page.getByTestId("loan-lost-button")).toHaveCount(1);
    await checkDialog(page, {
      name: "Ödüncü Kayıp Olarak Kapat",
      trigger: page.getByTestId("loan-lost-button"),
    });
    await page.getByTestId("loan-return-button").click();
    await expect(page.getByTestId("loans-feedback")).toContainText("iade alındı");
  });

  test("bulk edit and delete of shelves", async ({ page }) => {
    await login(page, "synthetic.librarian");
    await page.getByTestId("nav-units").click();
    const code = `DLG${String(Date.now()).slice(-6)}`;
    await page.getByTestId("shelf-single-code-input").fill(code);
    await page.getByTestId("shelf-single-submit").click();
    await page.getByRole("checkbox", { name: `${code} rafını seç` }).check();
    await checkDialog(page, {
      name: "Kitapları Rafa Yerleştir",
      trigger: page.getByTestId("place-open"),
    });
    await checkDialog(page, {
      name: "Rafları Toplu Düzenle",
      trigger: page.getByTestId("shelf-bulk-edit"),
    });
    await checkDialog(page, {
      name: "Başka Rafa Taşı",
      trigger: page.getByTestId("shelf-bulk-move"),
    });
    await checkDialog(page, {
      name: "Rafları Sil",
      trigger: page.getByTestId("shelf-bulk-delete"),
    });
    await page.getByTestId("shelf-bulk-delete").click();
    await page.getByTestId("shelf-delete-confirm").click();
    await expect(page.getByTestId("shelves-feedback")).toHaveText("1 raf silindi.");
  });

  test("new card for a student who has one", async ({ page }) => {
    await login(page, "synthetic.librarian");
    await page.getByTestId("nav-students").click();
    await checkDialog(page, {
      name: "Kartı Yenile ve Yeniden Bas",
      trigger: await reprintButton(page),
    });
  });

  test("correcting a title", async ({ page }) => {
    await login(page, "synthetic.librarian");
    await page.getByTestId("nav-catalog").click();
    await page.getByTestId("material-detail-button").first().click();
    await checkDialog(page, {
      name: "Eser Bilgilerini Düzenle",
      trigger: page.getByTestId("edit-material-button"),
    });
  });

  test("staff accounts: new, password reset and deactivation", async ({ page }) => {
    await login(page, "synthetic.school.admin");
    await page.getByTestId("nav-staff").click();
    const row = page
      .getByTestId("staff-table")
      .getByRole("row")
      .filter({ hasText: "synthetic.librarian" });
    await checkDialog(page, {
      name: "Yeni Görevli Hesabı",
      trigger: page.getByTestId("new-staff-button"),
    });
    await checkDialog(page, {
      name: "Görevli Parolasını Sıfırla",
      trigger: row.getByRole("button", { name: /^Parola Sıfırla/ }),
    });
    await checkDialog(page, {
      name: "Görevli Hesabını Pasife Al",
      trigger: row.getByRole("button", { name: /^Pasife Al/ }),
    });
  });

  test("password change, on desktop and from the phone's account menu", async ({
    page,
  }) => {
    await login(page, "synthetic.librarian");
    await checkDialog(page, {
      name: "Parola Değiştir",
      trigger: page.getByTestId("change-password-button"),
    });

    await page.setViewportSize(PHONE);
    const account = page.getByTestId("account-menu-button");
    await account.click();
    await checkDialog(page, {
      name: "Parola Değiştir",
      trigger: page.getByTestId("change-password-button"),
      returnsTo: account,
    });
  });

  test("navigation drawer on phones", async ({ page }) => {
    await login(page, "synthetic.librarian", PHONE);
    const menu = page.getByTestId("mobile-menu-button");
    await checkDialog(page, { name: "Gezinme Menüsü", trigger: menu });

    await menu.click();
    await page.mouse.click(PHONE.width - 10, 400);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(menu).toBeFocused();
  });

  test("Escape waits while a request that must not be lost is running", async ({
    page,
  }) => {
    await login(page, "synthetic.librarian");
    await page.getByTestId("nav-students").click();
    await (await reprintButton(page)).click();
    const confirm = page.getByTestId("confirm-reprint-card-code-btn");
    await expect(confirm).toBeVisible();

    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route("**/cards/issue-pdf", async (route) => {
      await held;
      await route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
    });
    const dialog = page.getByRole("dialog", { name: "Kartı Yenile ve Yeniden Bas" });
    await confirm.click();
    await expect(confirm).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();

    answer();
    await expect(dialog.getByRole("alert")).toBeVisible();
    expect(await focusIsInside(dialog)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });

  test("bulk class deactivation dialog on StudentsPage", async ({ page }) => {
    await login(page, "synthetic.librarian");
    await page.getByTestId("nav-students").click();
    await expect(page.getByTestId("students-table")).toBeVisible();
    await checkDialog(page, {
      name: "Sınıf / Şube Toplu Pasife Alma",
      trigger: page.getByTestId("bulk-deactivate-open-btn"),
    });
  });

  test("new inventory count session dialog on InventorySessionsPage", async ({
    page,
  }) => {
    await login(page, "synthetic.librarian");
    await page.getByTestId("nav-inventory-count").click();
    await expect(page.getByTestId("inventory-sessions-page")).toBeVisible();
    await checkDialog(page, {
      name: "Yeni Envanter Sayımı Başlat",
      trigger: page.getByTestId("inventory-new-session-btn"),
    });
  });

  test("damage report create, inspect, and resolve dialogs on DamageReportsPage", async ({
    page,
  }) => {
    await login(page, "synthetic.librarian");
    const assetCode = `DMG-DLG-${String(Date.now()).slice(-5)}`;
    await page.getByTestId("nav-catalog").click();
    await page.getByTestId("new-material-button").click();
    await page.getByTestId("material-title-input").fill("Sentetik Hasar Modal Kitabı");
    await page.getByTestId("material-author-input").fill("Sentetik Yazar");
    await page.getByTestId("create-material-submit").click();
    await page.getByTestId("copy-asset-input").fill(assetCode);
    await page.getByTestId("add-copy-submit").click();
    await expect(page.getByTestId("copies-table")).toContainText(assetCode);

    await page.getByTestId("nav-damage-reports").click();
    await expect(page.getByTestId("damage-reports-page")).toBeVisible();
    await checkDialog(page, {
      name: "Yeni Hasar Kaydı Oluştur",
      trigger: page.getByTestId("damage-new-report-btn"),
    });

    // Open a damage report so inspect and resolve dialogs can also be checked
    await page.getByTestId("damage-new-report-btn").click();
    await page.getByTestId("damage-create-asset-input").fill(assetCode);
    await page
      .getByTestId("damage-create-description")
      .fill("Modal erişilebilirlik denetimi için sentetik hasar kaydı.");
    await page.getByTestId("damage-create-submit").click();
    await expect(page.getByTestId("damage-create-dialog")).toHaveCount(0);

    await page.getByTestId("damage-search-input").fill(assetCode);
    await page.getByTestId("damage-search-submit").click();
    const row = page.getByTestId(`damage-row-${assetCode}`);
    await expect(row).toBeVisible();

    await checkDialog(page, {
      name: "Hasar Kaydı Ayrıntısı",
      trigger: row.getByTestId("damage-inspect-btn"),
    });
    await checkDialog(page, {
      name: "Hasar Kaydını Güncelle / Çözümle",
      trigger: row.getByTestId("damage-resolve-btn"),
    });
  });
});
