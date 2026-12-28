import { loginAsStaff } from "./auth-helpers";
import { expect, test, type Page } from "./fixtures";

/** Titles with one copy each, none of them on a shelf, and two shelves; made through the API. */
async function prepare(page: Page) {
  const runId = String(Date.now()).slice(-7);
  await page.goto("/");
  const login = await page.request.post("/api/v1/auth/login", {
    data: {
      username: "synthetic.librarian",
      password: process.env.SEED_DEFAULT_PASSWORD ?? "FarabiDev2026!",
    },
  });
  const { accessToken } = (await login.json()) as { accessToken: string };
  const post = async (url: string, data: object) => {
    const res = await page.request.post(url, {
      data,
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(res.ok(), await res.text()).toBe(true);
    return (await res.json()) as { id: string; schoolMaterialId: string };
  };
  const units = await page.request.get("/api/v1/units", {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  const unitId = ((await units.json()) as { items: { id: string; isActive: boolean }[] }).items.find(
    (unit) => unit.isActive,
  )!.id;
  const shelves = [`YER${runId}-1`, `YER${runId}-2`];
  for (const code of shelves) {
    await post("/api/v1/inventory/shelves", { libraryUnitId: unitId, code });
  }
  const books: string[] = [];
  for (const n of [1, 2, 3, 4]) {
    const { schoolMaterialId } = await post("/api/v1/materials", {
      title: `E2E Yerleşen Kitap ${runId} ${n}`,
      author: "Sentetik Yazar",
      materialType: "book",
    });
    const assetNumber = `YRK-${runId}-${n}`;
    await post("/api/v1/copies", { schoolMaterialId, unitId, assetNumber });
    books.push(assetNumber);
  }
  await loginAsStaff(page, "synthetic.librarian");
  await page.getByTestId("nav-units").click();
  return { shelves: shelves as [string, string], books };
}

/** A USB scanner: keys faster than any typist, and Enter at the end. */
async function scan(page: Page, code: string) {
  await page.keyboard.type(code, { delay: 3 });
  await page.keyboard.press("Enter");
}

const countOn = (page: Page, code: string) =>
  page.getByTestId(`shelf-row-${code}`).getByTestId("shelf-copy-count");

async function unshelved(page: Page) {
  return Number.parseInt(await page.getByTestId("unshelved-count").innerText(), 10);
}

test("books are scanned one after another onto a shelf, then onto the next", async ({ page }) => {
  const { shelves, books } = await prepare(page);
  const before = await unshelved(page);
  let lookups = 0;
  await page.route("**/api/v1/barcode/lookup", (route) => {
    lookups += 1;
    return route.continue();
  });
  // Slower than the scanner, so that scans have to wait in line.
  await page.route("**/inventory/shelves/*/copies", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await route.continue();
  });

  await page.getByTestId("place-open").click();
  const dialog = page.getByRole("dialog", { name: "Kitapları Rafa Yerleştir" });
  await expect(dialog.getByTestId("place-start")).toBeDisabled();
  await dialog.getByLabel("Hangi rafa?").selectOption({ label: shelves[0] });
  await dialog.getByTestId("place-start").click();
  await expect(dialog.getByTestId("place-shelf-name")).toHaveText(shelves[0]);
  await expect(dialog.getByTestId("place-code")).toBeFocused();

  for (const book of books.slice(0, 3)) await scan(page, book);
  await expect(dialog.getByTestId("place-summary")).toContainText("sırada");
  // Nothing is lost by closing too early.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId("place-summary")).toHaveText("3 kitap yerleştirildi");
  await expect(dialog.getByTestId("place-shelf-count")).toContainText("Rafta 3 nüsha");
  await expect(dialog.getByTestId("place-log").getByRole("listitem")).toHaveCount(3);

  // Also when the focus is not in the field.
  await dialog.getByTestId("place-shelf-name").click();
  await scan(page, books[3]!);
  await expect(dialog.getByTestId("place-summary")).toHaveText("4 kitap yerleştirildi");
  await scan(page, books[3]!);
  await expect(dialog.getByTestId("place-log")).toContainText(`zaten ${shelves[0]} rafında`);
  await expect(dialog.getByTestId("place-summary")).toHaveText("4 kitap yerleştirildi");

  await dialog.getByTestId("place-change-shelf").click();
  await dialog.getByLabel("Hangi rafa?").selectOption({ label: shelves[1] });
  await dialog.getByTestId("place-start").click();
  await scan(page, books[0]!);
  await expect(dialog.getByTestId("place-log")).toContainText(`${shelves[0]} → ${shelves[1]}`);
  expect(lookups).toBe(0);

  await dialog.getByTestId("place-finish").click();
  await expect(dialog).toHaveCount(0);
  await expect(countOn(page, shelves[0])).toHaveText("3");
  await expect(countOn(page, shelves[1])).toHaveText("1");
  if (before > 4) expect(await unshelved(page)).toBe(before - 4);
  else await expect(page.getByTestId("unshelved-count")).toHaveCount(0);
});

test("a scan that was not saved stays in sight until it is repeated", async ({ page }) => {
  const { shelves, books } = await prepare(page);
  await page.getByRole("checkbox", { name: `${shelves[0]} rafını seç` }).check();
  await page.getByTestId("place-open").click();
  const dialog = page.getByRole("dialog", { name: "Kitapları Rafa Yerleştir" });
  // The one selected shelf is already chosen.
  await dialog.getByTestId("place-start").click();
  await expect(dialog.getByTestId("place-shelf-name")).toHaveText(shelves[0]);

  const failures = dialog.getByTestId("place-failures");
  await scan(page, "9789750719387");
  await expect(failures).toContainText("ISBN");
  await scan(page, "STD123456789012");
  await expect(failures).toContainText("kitap etiketi değil");
  await expect(failures).not.toContainText("STD123");
  await failures.getByRole("button", { name: "Uyarıyı Kapat" }).click();
  await expect(failures).toHaveCount(0);

  await page.route("**/inventory/shelves/*/copies", (route) => route.abort());
  await scan(page, books[0]!);
  await expect(failures).toContainText(books[0]!);
  await page.unroute("**/inventory/shelves/*/copies");
  await scan(page, books[1]!);
  await expect(dialog.getByTestId("place-summary")).toHaveText("1 kitap yerleştirildi");
  await expect(failures).toContainText(books[0]!);
  await scan(page, books[0]!);
  await expect(failures).toHaveCount(0);
  await expect(dialog.getByTestId("place-summary")).toHaveText("2 kitap yerleştirildi");
});

test("a book that is still lent out is pointed out", async ({ page }) => {
  const { shelves, books } = await prepare(page);
  await page.route("**/inventory/shelves/*/copies", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), loanStatus: "loaned" } });
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByTestId("place-open").click();
  const dialog = page.getByRole("dialog", { name: "Kitapları Rafa Yerleştir" });
  await dialog.getByLabel("Hangi rafa?").selectOption({ label: shelves[0] });
  await dialog.getByTestId("place-start").click();
  await dialog.getByTestId("place-code").fill(books[0]!);
  await dialog.getByTestId("place-submit").click();
  await expect(dialog.getByTestId("place-log")).toContainText("iade alın");
  expect(
    await dialog.evaluate((el) => el.scrollWidth > el.clientWidth),
  ).toBe(false);
});
