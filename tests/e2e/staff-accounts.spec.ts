import AxeBuilder from "@axe-core/playwright";
import { loginAsStaff } from "./auth-helpers";
import { expect, test, type Page } from "./fixtures";

const OWN_PASSWORD = "SentetikGorevli2026!";

async function openStaffPage(page: Page) {
  await page.goto("/");
  await loginAsStaff(page, "synthetic.school.admin");
  await page.getByTestId("nav-staff").click();
}

/** Opens the account on the "Görevliler" page and returns the temporary password. */
async function createStaff(page: Page, fullName: string, username: string, role: string) {
  await page.getByTestId("new-staff-button").click();
  const dialog = page.getByRole("dialog", { name: "Yeni Görevli Hesabı" });
  await dialog.getByLabel("Ad Soyad").fill(fullName);
  await dialog.getByLabel("Kullanıcı Adı").fill(username);
  await dialog.getByRole("radio", { name: role }).check();
  await dialog.getByRole("button", { name: "Hesap Oluştur" }).click();
  const issued = page.getByRole("dialog", { name: "Görevli Giriş Bilgileri" });
  await expect(issued.getByTestId("reset-username")).toHaveText(username);
  const password = await issued.getByTestId("reset-temp-password").innerText();
  await issued.getByRole("button", { name: "Tamam, Kapat" }).click();
  return password;
}

async function choosePassword(page: Page, current: string, next: string) {
  await expect(page.getByTestId("temporary-password-page")).toBeVisible();
  await page.getByTestId("change-password-current").fill(current);
  await page.getByTestId("change-password-new").fill(next);
  await page.getByTestId("change-password-confirm").fill(next);
  await page.getByTestId("change-password-submit").click();
}

function staffRow(page: Page, username: string) {
  return page.getByTestId("staff-table").getByRole("row").filter({ hasText: username });
}

test("an administrator hands the school over to a second one", async ({
  page,
  browser,
}) => {
  const runId = String(Date.now()).slice(-6);
  const first = { fullName: `E2E Giden ${runId}`, username: `e2e.giden.${runId}` };
  const second = { fullName: `E2E Gelen ${runId}`, username: `e2e.gelen.${runId}` };
  await openStaffPage(page);
  const password = await createStaff(page, first.fullName, first.username, "Okul Yöneticisi");
  await expect(page.getByTestId("staff-status")).toContainText(first.fullName);

  const firstPage = await (await browser.newContext()).newPage();
  await firstPage.goto("/");
  await loginAsStaff(firstPage, first.username, password);
  await choosePassword(firstPage, password, OWN_PASSWORD);
  await firstPage.getByTestId("nav-staff").click();

  // The own account has no buttons, so nobody can lock themselves out here.
  const ownRow = staffRow(firstPage, first.username);
  await expect(ownRow).toContainText("(siz)");
  await expect(ownRow.getByRole("button")).toHaveCount(0);
  const secondPassword = await createStaff(
    firstPage,
    second.fullName,
    second.username,
    "Okul Yöneticisi",
  );

  const secondPage = await (await browser.newContext()).newPage();
  await secondPage.goto("/");
  await loginAsStaff(secondPage, second.username, secondPassword);
  await choosePassword(secondPage, secondPassword, OWN_PASSWORD);
  await secondPage.getByTestId("nav-staff").click();
  const formerRow = staffRow(secondPage, first.username);
  await formerRow.getByRole("button", { name: `Pasife Al: ${first.fullName}` }).click();
  await secondPage
    .getByRole("dialog", { name: "Görevli Hesabını Pasife Al" })
    .getByRole("button", { name: "Pasife Al" })
    .click();
  await expect(formerRow).toContainText("Pasif");

  // The one who has left is signed out and cannot come back.
  await firstPage.reload();
  await loginAsStaff(firstPage, first.username, OWN_PASSWORD);
  await expect(firstPage.getByText("Kullanıcı adı veya şifre hatalı.")).toBeVisible();

  await page.getByTestId("staff-search").fill(second.username);
  await page.keyboard.press("Enter");
  await staffRow(page, second.username)
    .getByRole("button", { name: `Pasife Al: ${second.fullName}` })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Pasife Al" }).click();
  await expect(staffRow(page, second.username)).toContainText("Pasif");
});

test("a librarian and a duty student get a forgotten password replaced", async ({
  page,
  browser,
}) => {
  const runId = String(Date.now()).slice(-6);
  await openStaffPage(page);
  for (const role of ["Kütüphaneci", "Görevli Öğrenci"]) {
    const username = `e2e.${role === "Kütüphaneci" ? "kutup" : "nobet"}.${runId}`;
    const fullName = `E2E ${role} ${runId}`;
    const lost = await createStaff(page, fullName, username, role);
    await expect(staffRow(page, username)).toContainText(role);

    await staffRow(page, username)
      .getByRole("button", { name: `Parola Sıfırla: ${fullName}` })
      .click();
    await page
      .getByRole("dialog", { name: "Görevli Parolasını Sıfırla" })
      .getByRole("button", { name: "Onayla ve Sıfırla" })
      .click();
    const issued = page.getByRole("dialog", { name: "Görevli Giriş Bilgileri" });
    const password = await issued.getByTestId("reset-temp-password").innerText();
    expect(password).not.toBe(lost);
    await page.keyboard.press("Escape");
    await expect(issued).toBeVisible();
    await issued.getByRole("button", { name: "Tamam, Kapat" }).click();

    const context = await browser.newContext();
    const staffPage = await context.newPage();
    await staffPage.goto("/");
    await loginAsStaff(staffPage, username, password);
    await choosePassword(staffPage, password, OWN_PASSWORD);
    await expect(staffPage.getByTestId("shell-role-badge")).toHaveText(role);
    await expect(staffPage.getByTestId("nav-circulation")).toBeVisible();
    await expect(staffPage.getByTestId("nav-staff")).toHaveCount(0);
    await context.close();

    await staffRow(page, username)
      .getByRole("button", { name: `Pasife Al: ${fullName}` })
      .click();
    await page.getByRole("dialog").getByRole("button", { name: "Pasife Al" }).click();
    await expect(staffRow(page, username)).toContainText("Pasif");
  }
});

test("the role has to be chosen, and the page has no accessibility violations", async ({
  page,
}) => {
  await openStaffPage(page);
  await expect(staffRow(page, "synthetic.school.admin")).toContainText("(siz)");
  const scan = () =>
    new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect((await scan()).violations).toEqual([]);

  await page.getByTestId("new-staff-button").click();
  const dialog = page.getByRole("dialog", { name: "Yeni Görevli Hesabı" });
  await dialog.getByLabel("Ad Soyad").fill("Sentetik Görevsiz");
  await dialog.getByLabel("Kullanıcı Adı").fill(`e2e.gorevsiz.${Date.now()}`);
  await dialog.getByRole("button", { name: "Hesap Oluştur" }).click();
  await expect(dialog.getByRole("radio", { name: "Kütüphaneci" })).toBeFocused();
  await expect(dialog.getByRole("button", { name: "Hesap Oluştur" })).toBeVisible();
});
