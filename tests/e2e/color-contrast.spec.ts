import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "./fixtures";

const PASSWORD = process.env.SEED_DEFAULT_PASSWORD ?? "FarabiDev2026!";
const SURFACES = ["paper", "night", "amoled"];
const ACCENTS = [
  "terracotta",
  "blue",
  "green",
  "red",
  "brown",
  "petrol",
  "plum",
  "graphite",
];

/** Text below WCAG AA contrast on the current screen, or in one part, in the given themes. */
async function lowContrastText(
  page: Page,
  accents: string[],
  part = "body",
): Promise<string[]> {
  const found: string[] = [];
  for (const surface of SURFACES) {
    for (const accent of accents) {
      await page.evaluate(
        ([surface, accent]) => {
          const root = document.documentElement;
          root.dataset.surface = surface;
          root.dataset.accent = accent;
          root.dataset.theme = surface === "paper" ? "light" : "dark";
          root.classList.toggle("dark", surface !== "paper");
        },
        [surface, accent],
      );
      const { violations, incomplete } = await new AxeBuilder({ page })
        .include(part)
        .withRules(["color-contrast"])
        .analyze();
      // axe leaves single characters, such as a step number, undecided but measures them.
      const undecided = incomplete
        .flatMap((v) => v.nodes)
        .filter(({ any: [check] }) => {
          return (
            check?.data?.messageKey === "shortTextContent" &&
            check.data.contrastRatio < 4.5
          );
        });
      for (const node of [...violations.flatMap((v) => v.nodes), ...undecided]) {
        const { contrastRatio } = node.any[0]?.data ?? {};
        found.push(`${surface}/${accent}: ${contrastRatio}:1 ${node.html}`);
      }
    }
  }
  return found;
}

test.describe("Text contrast in all themes (WCAG AA)", () => {
  test("login screen (all 3 tabs), with the booklet closed and open", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/");
    // Görevli tab + error alert
    await page.getByTestId("login-tab-staff").click();
    await page.getByTestId("login-username").fill("synthetic.librarian");
    await page.getByTestId("login-password").fill("YanlisSifre999!");
    await page.getByTestId("login-submit").click();
    await expect(page.getByRole("alert")).toBeVisible();
    expect(await lowContrastText(page, ACCENTS)).toEqual([]);

    // Öğretmen tab
    await page.getByTestId("login-tab-teacher").click();
    await expect(page.getByTestId("login-panel-teacher")).toBeVisible();
    expect(await lowContrastText(page, ACCENTS)).toEqual([]);

    // Öğrenci tab + error alert
    await page.getByTestId("login-tab-student").click();
    await page.getByTestId("login-school-number").fill("SYN-0901");
    await page.getByTestId("login-card-code").fill("000000");
    await page.getByTestId("login-submit").click();
    await expect(page.getByRole("alert")).toBeVisible();
    expect(await lowContrastText(page, ACCENTS)).toEqual([]);

    await page.getByTestId("welcome-book-open-btn").click();
    await expect(page.getByTestId("welcome-book-cover")).toBeHidden();
    // The pages fade in; measured half-way, every colour is too pale.
    await expect(page.locator(".farabi-book-spread-wrap")).toHaveCSS("opacity", "1");
    expect(await lowContrastText(page, ["terracotta"])).toEqual([]);
  });

  test("circulation desk, in every step of a checkout and a return", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto("/");
    await page.getByTestId("login-username").fill("synthetic.librarian");
    await page.getByTestId("login-password").fill(PASSWORD);
    await page.getByTestId("login-submit").click();
    await page.getByTestId("nav-circulation").click();
    await expect(page.getByTestId("desk-student-input")).toBeVisible();
    expect(await lowContrastText(page, ACCENTS)).toEqual([]);

    await page.getByTestId("desk-student-input").fill("SYN-0901");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("desk-selected-student")).toBeVisible();
    await page.getByTestId("desk-copy-input").fill("FRB-999999");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("desk-feedback")).toBeVisible();
    expect(await lowContrastText(page, ["terracotta", "graphite"])).toEqual([]);

    await page.getByTestId("desk-mode-return").click();
    await expect(page.getByTestId("desk-return-camera-button")).toBeVisible();
    expect(await lowContrastText(page, ["terracotta", "graphite"])).toEqual([]);
  });

  test("kiosk shelf, with books on the shelf, lent out and in an empty group", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const book = {
      materialId: "11111111-1111-4111-8111-111111111111",
      title: "Sentetik Kitap",
      author: "Sentetik Yazar",
      hasCover: false,
      coverVersion: null,
      shelfCode: "B2",
    };
    const lent = { ...book, dueDate: "2027-01-20" };
    const none = { items: [], total: 0 };
    let groups: object = { available: { items: [book], total: 60 }, onLoan: none };
    await page.route(/\/kiosk\/[^/]+\/search/, (route) =>
      route.fulfill({
        json: { schoolCode: "DZC-FARABI-AL", shelfCode: "B2", ...groups },
      }),
    );
    await page.goto("/?kiosk=DZC-FARABI-AL&shelf=B2");
    await expect(page.getByTestId("kiosk-shelf-empty")).toHaveCount(1);
    await expect(page.getByTestId("kiosk-shelf-available")).toContainText(
      "İlk 1 kitap gösteriliyor",
    );
    expect(await lowContrastText(page, ACCENTS)).toEqual([]);

    groups = { available: none, onLoan: { items: [lent], total: 1 } };
    await page.reload();
    await expect(page.getByTestId("kiosk-shelf-on-loan")).toContainText(
      "Tahmini dönüş: 20.01.2027",
    );
    expect(await lowContrastText(page, ACCENTS)).toEqual([]);
  });

  test("shelf management, with active and inactive shelves and a selection", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const shelf = {
      id: "11111111-1111-4111-8111-111111111111",
      libraryUnitId: "22222222-2222-4222-8222-222222222222",
      libraryUnitName: "Ana Kütüphane",
      code: "A1",
      label: "Edebiyat",
      sortOrder: 1,
      isActive: true,
      copyCount: 2,
    };
    const inactive = {
      ...shelf,
      id: "33333333-3333-4333-8333-333333333333",
      code: "A2",
      isActive: false,
    };
    // The unit of the shelves above, so that books can be placed on them.
    await page.route("**/api/v1/units", async (route) => {
      const response = await route.fetch();
      const { items } = (await response.json()) as { items: object[] };
      await route.fulfill({
        response,
        json: { items: [{ ...items[0], id: shelf.libraryUnitId, isActive: true }] },
      });
    });
    await page.route("**/inventory/shelves?*", (route) =>
      route.fulfill({ json: { items: [shelf, inactive], unshelvedCopyCount: 7 } }),
    );
    await page.goto("/");
    await page.getByTestId("login-username").fill("synthetic.librarian");
    await page.getByTestId("login-password").fill(PASSWORD);
    await page.getByTestId("login-submit").click();
    await page.getByTestId("nav-units").click();
    await page.getByRole("checkbox", { name: "A1 rafını seç" }).check();
    await expect(page.getByTestId("shelf-bulk-bar")).toBeVisible();
    expect(await lowContrastText(page, ACCENTS)).toEqual([]);
    await page.getByTestId("shelf-bulk-delete").click();
    await expect(page.getByTestId("shelf-blocked-list")).toBeVisible();
    expect(await lowContrastText(page, ["terracotta", "graphite"])).toEqual([]);
    await page.keyboard.press("Escape");

    await page.route("**/inventory/shelves/*/copies", (route) =>
      route.fulfill({
        json: {
          copyId: "44444444-4444-4444-8444-444444444444",
          assetNumber: "FRB-000001",
          materialTitle: "Sentetik Kitap",
          loanStatus: "loaned",
          alreadyThere: false,
          previousShelfCode: null,
          newUnitName: null,
          shelfCopyCount: 3,
        },
      }),
    );
    await page.getByTestId("place-open").click();
    await page.getByTestId("place-start").click();
    for (const code of ["9789750719387", "FRB-000001"]) {
      await page.getByTestId("place-code").fill(code);
      await page.keyboard.press("Enter");
    }
    await expect(page.getByTestId("place-failures")).toBeVisible();
    await expect(page.getByTestId("place-log")).toContainText("Ödünçte");
    expect(await lowContrastText(page, ["terracotta", "graphite"])).toEqual([]);
  });

  test("Excel import that would double copies, in both modes", async ({ page }) => {
    test.setTimeout(60_000);
    const row = {
      rowNumber: 2,
      status: "valid",
      assetNumber: null,
      isbn: null,
      title: "Sentetik Kitap",
      author: "Sentetik Yazar",
      publisher: null,
      publicationYear: null,
      messages: ["Bu eser okulunuzda zaten kayıtlı."],
    };
    await page.route("**/meb/import/preview?*", (route) =>
      route.fulfill({
        json: {
          totalRows: 2,
          validRows: 1,
          warningRows: 1,
          errorRows: 0,
          existingTitleBlankAssetRows: 1,
          rows: [row, { ...row, rowNumber: 3, status: "warning" }],
        },
      }),
    );
    await page.goto("/");
    await page.getByTestId("login-username").fill("synthetic.librarian");
    await page.getByTestId("login-password").fill(PASSWORD);
    await page.getByTestId("login-submit").click();
    await page.getByTestId("nav-transfer").click();
    await page.getByTestId("meb-file-input").setInputFiles({
      name: "meb.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: Buffer.from("sentetik"),
    });
    const section = '[aria-label="MEB 6 Sütun Excel İçe Aktarım"]';
    await page.getByTestId("meb-preview-btn").click();
    await expect(page.getByTestId("meb-existing-title-warning")).toBeVisible();
    expect(await lowContrastText(page, ACCENTS, section)).toEqual([]);
    await page.getByTestId("meb-mode-update_metadata_only").check();
    await page.getByTestId("meb-preview-btn").click();
    await expect(page.getByTestId("meb-warning-count")).toContainText("Eşleşmeyen");
    expect(await lowContrastText(page, ["terracotta", "graphite"], section)).toEqual([]);
  });

  test("search for missing covers, running, paused and refused", async ({ page }) => {
    test.setTimeout(60_000);
    const job = {
      status: "running",
      pauseReason: null as string | null,
      total: 1400,
      processed: 350,
      matched: 200,
      skipped: 145,
      failed: 5,
      startedAt: "2027-01-20T09:00:00.000Z",
      finishedAt: null,
    };
    await page.route("**/inventory/cover-backfill", (route) =>
      route.request().method() === "PATCH"
        ? route.fulfill({
            status: 409,
            json: { error: { code: "COVER_BACKFILL_STATE_CHANGED", message: "Durum değişmiş." } },
          })
        : route.fulfill({ json: { online: true, missingCovers: 1200, eligible: 1050, job } }),
    );
    await page.goto("/");
    await page.getByTestId("login-username").fill("synthetic.school.admin");
    await page.getByTestId("login-password").fill(PASSWORD);
    await page.getByTestId("login-submit").click();
    await page.getByTestId("nav-ops").click();
    const panel = '[data-testid="cover-backfill-panel"]';
    await expect(page.locator(panel)).toContainText("%25");
    expect(await lowContrastText(page, ACCENTS, panel)).toEqual([]);

    Object.assign(job, { status: "paused", pauseReason: "offline" });
    await page.getByTestId("cover-backfill-pause").click();
    await expect(page.locator(panel).getByRole("alert")).toBeVisible();
    await expect(page.getByTestId("cover-backfill-resume")).toBeVisible();
    expect(await lowContrastText(page, ACCENTS, panel)).toEqual([]);
  });

  test("read-only student portal views (Okuduklarım, Ödünç & Rezervasyonlarım, Okulda Popüler Kitaplar)", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.goto("/");
    await page.getByTestId("login-tab-student").click();
    await page.getByTestId("login-school-number").fill("SYN-0901");
    await page.getByTestId("login-card-code").fill(
      process.env.SEED_STUDENT_CARD_CODE ?? "246810",
    );
    await page.getByTestId("login-submit").click();

    await expect(page.getByTestId("student-read-books-page")).toBeVisible();
    expect(await lowContrastText(page, ACCENTS)).toEqual([]);

    await page.getByTestId("nav-my-loans").click();
    await expect(page.getByTestId("student-loans-page")).toBeVisible();
    expect(await lowContrastText(page, ACCENTS)).toEqual([]);

    await page.getByTestId("nav-popular-books").click();
    await expect(page.getByTestId("student-popular-books-page")).toBeVisible();
    expect(await lowContrastText(page, ACCENTS)).toEqual([]);
  });
});
