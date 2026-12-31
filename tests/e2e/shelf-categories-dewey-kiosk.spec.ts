import AxeBuilder from "@axe-core/playwright";
import { loginAsStaff } from "./auth-helpers";
import { expect, test, type Page } from "./fixtures";

const SCHOOL_CODE = "DZC-FARABI-AL";
const SURFACES = ["paper", "night", "amoled"] as const;
const ACCENTS = [
  "terracotta",
  "blue",
  "green",
  "red",
  "brown",
  "petrol",
  "plum",
  "graphite",
] as const;

async function assertZeroAxeViolations(
  page: Page,
  accents: readonly string[],
  selector = "body",
) {
  const failures: string[] = [];
  for (const surface of SURFACES) {
    for (const accent of accents) {
      await page.evaluate(
        ([s, a]) => {
          const root = document.documentElement;
          root.dataset.surface = s;
          root.dataset.accent = a;
          root.dataset.theme = s === "paper" ? "light" : "dark";
          root.classList.toggle("dark", s !== "paper");
        },
        [surface, accent],
      );
      const { violations } = await new AxeBuilder({ page })
        .include(selector)
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      for (const v of violations) {
        for (const node of v.nodes) {
          failures.push(`${surface}/${accent} [${v.id}]: ${node.html}`);
        }
      }
    }
  }
  // Restore default surface & accent
  await page.evaluate(() => {
    const root = document.documentElement;
    root.dataset.surface = "paper";
    root.dataset.accent = "terracotta";
    root.dataset.theme = "light";
    root.classList.remove("dark");
  });
  expect(failures).toEqual([]);
}

test.describe("Shelf Categories, DOS 20 Suggestions & Kiosk Category Browsing", () => {
  test("configures DOS 20 shelf, surfaces Dewey suggestions in copy & place-on-shelf flows, browses Kiosk by category, and passes Axe across themes", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const runId = Date.now().toString().slice(-6);
    const revSuffix = Math.max(0, 9_999_999_999 - Math.floor(Date.now() / 1000))
      .toString(36)
      .toUpperCase()
      .padStart(7, "0");
    const litShelfCode = `E-${revSuffix}`;
    const histShelfCode = `T-${revSuffix}`;
    const bookTitle = `E2E DOS20 Türk Romanı ${runId}`;
    const bookAsset = `DOS-${runId}-1`;

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/");
    await loginAsStaff(page, "synthetic.librarian");

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    // 1. Configure shelves with DOS 20 presets in Birimler / Raflar
    await page.getByTestId("nav-units").click();
    await expect(page.getByTestId("shelves-section")).toBeVisible();

    await page.getByTestId("shelf-single-code-input").fill(litShelfCode);
    await page
      .getByTestId("shelf-single-preset-select")
      .selectOption("dos20-810");
    await expect(
      page.getByTestId("shelf-single-category-input"),
    ).toHaveValue("Türk Edebiyatı");
    await expect(page.getByTestId("shelf-single-dewey-input")).toHaveValue(
      "810-819",
    );
    await page.getByTestId("shelf-single-submit").click();

    const litRow = page.getByTestId(`shelf-row-${litShelfCode}`);
    await expect(litRow).toBeVisible();
    await expect(litRow).toContainText("Türk Edebiyatı");
    await expect(litRow).toContainText("810-819");

    // Add second shelf without preset, then edit inline with DOS 20 preset
    await page.getByTestId("shelf-single-code-input").fill(histShelfCode);
    await page.getByTestId("shelf-single-submit").click();
    const histRow = page.getByTestId(`shelf-row-${histShelfCode}`);
    await expect(histRow).toBeVisible();

    await page.getByTestId(`shelf-edit-${histShelfCode}`).click();
    await page
      .getByTestId(`shelf-inline-preset-${histShelfCode}`)
      .selectOption("dos20-900");
    await page.getByTestId(`shelf-inline-save-${histShelfCode}`).click();
    await expect(histRow).toContainText("Tarih, Coğrafya & Biyografi");
    await expect(histRow).toContainText("900-999");

    // Verify Axe WCAG AA on shelf management UI across all 3 surfaces x key accents
    await assertZeroAxeViolations(
      page,
      ["terracotta", "blue", "graphite"],
      '[data-testid="shelves-section"]',
    );

    // 2. Verify Dewey suggestion in PlaceOnShelfDialog (before starting scan)
    await page.getByTestId("place-open").click();
    const placeDialog = page.getByTestId("place-dialog");
    await expect(placeDialog).toBeVisible();
    await placeDialog.getByTestId("place-dewey-input").fill("813.01");
    const placeSuggestion = placeDialog.getByTestId(
      `place-suggest-shelf-${litShelfCode}`,
    );
    await expect(placeSuggestion).toContainText(
      `Önerilen raf: ${litShelfCode} — Türk Edebiyatı (810-819)`,
    );
    await placeSuggestion.click();
    await expect(placeDialog.getByTestId("place-start")).toBeEnabled();
    await page.keyboard.press("Escape");
    await expect(placeDialog).toHaveCount(0);

    // 3. Create material with Dewey 813.01 and verify one-click Dewey shelf suggestion on MaterialDetailPage
    await page.getByTestId("nav-catalog").click();
    await page.getByTestId("new-material-button").click();
    await page.getByTestId("material-title-input").fill(bookTitle);
    await page.getByTestId("material-author-input").fill("Sentetik Yazar");
    await page.getByLabel("Dewey", { exact: true }).fill("813.01");
    await page.getByTestId("create-material-submit").click();
    await expect(page.getByTestId("material-detail-title")).toHaveText(
      bookTitle,
    );

    const addSuggestionBtn = page.getByTestId(
      `suggest-shelf-add-${litShelfCode}`,
    );
    await expect(addSuggestionBtn).toContainText(
      `Önerilen raf: ${litShelfCode} — Türk Edebiyatı (810-819)`,
    );
    // Clicking the suggestion selects the shelf without auto-submitting
    await addSuggestionBtn.click();
    await page.getByTestId("copy-asset-input").fill(bookAsset);
    await page.getByTestId("add-copy-submit").click();
    await expect(
      page
        .getByTestId("copy-shelf-badge")
        .filter({ hasText: litShelfCode })
        .first(),
    ).toBeVisible();

    // 4. Open unauthenticated Kiosk and browse by category + search
    await page.goto(`/?kiosk=${SCHOOL_CODE}`);
    await expect(page.getByTestId("kiosk-page")).toBeVisible();

    const categoryBar = page.getByTestId("kiosk-category-bar");
    await expect(categoryBar).toBeVisible();
    const litChip = page.getByTestId("kiosk-category-chip-Türk Edebiyatı");
    await expect(litChip).toBeVisible();
    await litChip.click();
    await expect(litChip).toHaveAttribute("aria-pressed", "true");

    // Combine category with text search
    await page.getByTestId("kiosk-search-input").fill(bookTitle);
    await page.getByTestId("kiosk-search-submit").click();

    const resultCard = page.getByTestId("kiosk-result-card").first();
    await expect(resultCard).toBeVisible();
    await expect(resultCard).toContainText(bookTitle);
    await expect(resultCard.getByTestId("kiosk-shelf-badge")).toHaveText(
      litShelfCode,
    );
    await expect(resultCard).toContainText("Türk Edebiyatı");
    await expect(
      resultCard.getByTestId("kiosk-availability-badge"),
    ).toContainText("Mevcut");

    // Verify Axe WCAG AA across ALL 3 surfaces × ALL 8 accents on Kiosk category view
    await assertZeroAxeViolations(
      page,
      ACCENTS,
      '[data-testid="kiosk-page"] main',
    );

    // Zero horizontal overflow on desktop & mobile viewports
    for (const vp of [
      { width: 1366, height: 768 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(vp);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow, `kiosk overflow at ${vp.width}x${vp.height}`).toBe(false);
    }

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("hides category bar in Kiosk when school has no configured shelf categories", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.route(/\/api\/v1\/kiosk\/[^/]+\/overview/, (route) =>
      route.fulfill({
        json: {
          schoolCode: SCHOOL_CODE,
          schoolName: "Farabi Anadolu Lisesi",
          schoolLogoDataUrl: null,
          shelves: [
            {
              id: "11111111-1111-4111-8111-111111111111",
              code: "A1",
              label: null,
              category: null,
              deweyRange: null,
              unitName: "Ana Kütüphane",
              bookCount: 1,
            },
          ],
          categories: [],
          totalActiveMaterials: 1,
        },
      }),
    );

    await page.goto(`/?kiosk=${SCHOOL_CODE}`);
    await expect(page.getByTestId("kiosk-page")).toBeVisible();
    await expect(page.getByTestId("kiosk-shelf-chip-A1")).toBeVisible();
    await expect(page.getByTestId("kiosk-category-bar")).toHaveCount(0);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
