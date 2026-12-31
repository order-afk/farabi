import AxeBuilder from "@axe-core/playwright";
import { loginAsStaff, DEFAULT_E2E_PASSWORD } from "./auth-helpers";
import { expect, test, type APIRequestContext, type Page } from "./fixtures";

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

interface SyntheticTitle {
  readonly id: string;
  readonly title: string;
}

test.describe("Catalog list book cover thumbnails", () => {
  let api: APIRequestContext;
  let headers: Record<string, string> = {};
  let tag = "";
  let createdIds: string[] = [];

  test.beforeEach(async ({ playwright, baseURL }) => {
    api = await playwright.request.newContext({ baseURL });
    const login = await api.post("/api/v1/auth/login", {
      data: { username: "synthetic.school.admin", password: DEFAULT_E2E_PASSWORD },
    });
    expect(login.status()).toBe(200);
    const { accessToken } = (await login.json()) as { accessToken: string };
    headers = { authorization: `Bearer ${accessToken}` };
    tag = `KAT${Date.now().toString().slice(-7)}`;
    createdIds = [];
  });

  test.afterEach(async () => {
    for (const id of createdIds) {
      await api.delete(`/api/v1/materials/${id}`, { headers });
    }
    await api.dispose();
  });

  async function createMaterial(title: string): Promise<SyntheticTitle> {
    const res = await api.post("/api/v1/materials", {
      headers,
      data: {
        title,
        author: "Sentetik Katalog Yazarı",
        materialType: "book",
      },
    });
    expect(res.status()).toBe(201);
    const { schoolMaterialId } = (await res.json()) as {
      schoolMaterialId: string;
    };
    createdIds.push(schoolMaterialId);
    return { id: schoolMaterialId, title };
  }

  async function uploadSyntheticCover(page: Page, materialId: string): Promise<void> {
    const dataUrl = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 48;
      canvas.height = 72;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#1d3557";
      ctx.fillRect(0, 0, 48, 72);
      ctx.fillStyle = "#f4a259";
      ctx.fillRect(8, 24, 32, 32);
      return canvas.toDataURL("image/png");
    });
    const res = await api.put(`/api/v1/inventory/materials/${materialId}/cover`, {
      headers,
      data: { dataUrl },
    });
    expect(res.status()).toBe(200);
  }

  async function openCatalogAndSearch(page: Page, query: string) {
    await page.getByTestId("nav-catalog").click();
    await expect(page.getByTestId("catalog-table")).toBeVisible();
    await page.getByTestId("catalog-search").fill(query);
    await page.getByTestId("catalog-search-submit").click();
  }

  test("renders deterministic SVG and lazy image covers, matches detail cover, falls back on image error, and passes Axe across themes", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/");
    const uncovered = await createMaterial(`Kapaksız Eser ${tag}`);
    const covered = await createMaterial(`Kapaklı Eser ${tag}`);
    await uploadSyntheticCover(page, covered.id);

    // 1. Verify catalog list API payload stays lean (no inline base64 data:image).
    const catalogRes = await api.get(`/api/v1/catalog?q=${encodeURIComponent(tag)}`, {
      headers,
    });
    expect(catalogRes.status()).toBe(200);
    const rawBody = await catalogRes.text();
    expect(rawBody).not.toContain("data:image");
    const catalogJson = JSON.parse(rawBody) as {
      items: Array<{
        schoolMaterialId: string;
        hasCover: boolean;
        coverVersion: string | null;
      }>;
    };
    const apiCovered = catalogJson.items.find(
      (i) => i.schoolMaterialId === covered.id,
    );
    const apiUncovered = catalogJson.items.find(
      (i) => i.schoolMaterialId === uncovered.id,
    );
    expect(apiCovered?.hasCover).toBe(true);
    expect(apiCovered?.coverVersion).toBeTruthy();
    expect(apiUncovered?.hasCover).toBe(false);
    expect(apiUncovered?.coverVersion).toBeNull();

    // 2. Log in, then record any console/page errors while exercising Catalog.
    await loginAsStaff(page, "synthetic.school.admin");
    await expect(page.getByTestId("nav-catalog")).toBeVisible();
    consoleErrors.length = 0;
    pageErrors.length = 0;
    await openCatalogAndSearch(page, tag);
    await expect(page.getByTestId("catalog-row")).toHaveCount(2);

    // 3. Uncovered row renders deterministic compact SVG thumbnail (not "-" placeholder).
    const uncoveredRow = page
      .getByTestId("catalog-row")
      .filter({ hasText: uncovered.title });
    const uncoveredThumb = uncoveredRow.getByTestId("book-cover");
    await expect(uncoveredThumb).toBeVisible();
    await expect(uncoveredThumb).toHaveAttribute("data-cover-size", "xs");
    await expect(uncoveredThumb).toHaveAttribute("data-has-image", "false");
    await expect(uncoveredThumb).toHaveAttribute("aria-hidden", "true");
    await expect(uncoveredRow.locator(".dewey-badge")).toHaveCount(0);

    const uncoveredBox = await uncoveredThumb.boundingBox();
    expect(uncoveredBox).not.toBeNull();
    expect(uncoveredBox!.width).toBeGreaterThanOrEqual(38);
    expect(uncoveredBox!.width).toBeLessThanOrEqual(46);
    expect(uncoveredBox!.height).toBeGreaterThanOrEqual(54);
    expect(uncoveredBox!.height).toBeLessThanOrEqual(66);

    const listSvg = uncoveredThumb.locator("svg");
    await expect(listSvg).toBeVisible();
    const listPattern = await listSvg.getAttribute("data-cover-pattern");
    const listPath = await listSvg.locator("path").getAttribute("d");
    const listBg = await uncoveredThumb
      .locator(":scope > div")
      .evaluate((el) => getComputedStyle(el).backgroundColor);

    // 4. Covered row renders lazy-loaded cover <img> with alt="" and natural dimensions.
    const coveredRow = page
      .getByTestId("catalog-row")
      .filter({ hasText: covered.title });
    const coveredThumb = coveredRow.getByTestId("book-cover");
    await expect(coveredThumb).toHaveAttribute("data-has-image", "true");
    const coveredImg = coveredRow.getByTestId("book-cover-image");
    await expect(coveredImg).toHaveAttribute("alt", "");
    await expect(coveredImg).toHaveAttribute("loading", "lazy");
    await expect(coveredImg).toHaveAttribute("decoding", "async");
    await expect
      .poll(() =>
        coveredImg.evaluate(
          (img: HTMLImageElement) => img.complete && img.naturalWidth === 48,
        ),
      )
      .toBe(true);

    // 5. Accessibility (0 Axe violations) across all 3 surfaces x 8 accents.
    for (const surface of SURFACES) {
      for (const accent of ACCENTS) {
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
        const axe = await new AxeBuilder({ page })
          .include('[data-testid="catalog-table"]')
          .analyze();
        expect(axe.violations, `${surface}/${accent}`).toEqual([]);
      }
    }

    // 6. Clicking Detay shows the exact same deterministic palette & geometric motif.
    await uncoveredRow.getByTestId("material-detail-button").click();
    const detailCover = page.locator(
      '[data-testid="book-cover"][data-cover-size="lg"]',
    );
    await expect(detailCover).toBeVisible();
    const detailSvg = detailCover.locator("svg");
    await expect(detailSvg).toHaveAttribute("data-cover-pattern", listPattern!);
    await expect(detailSvg.locator("path")).toHaveAttribute("d", listPath!);
    const detailBg = await detailCover
      .locator(":scope > div")
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(detailBg).toBe(listBg);

    // 7. Image decode error automatically falls back to deterministic SVG cover.
    await page.route(`**/api/v1/materials/${covered.id}/cover*`, (route) =>
      route.fulfill({
        status: 200,
        contentType: "image/png",
        body: Buffer.from("corrupted-cover-bytes"),
      }),
    );
    await openCatalogAndSearch(page, covered.title);
    await expect(page.getByTestId("catalog-row")).toHaveCount(1);
    const fallbackCover = page.getByTestId("catalog-row").getByTestId("book-cover");
    await expect(fallbackCover).toHaveAttribute("data-has-image", "false");
    await expect(fallbackCover.locator("svg")).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
