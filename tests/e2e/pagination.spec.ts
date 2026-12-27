import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "./fixtures";

const SYNTHETIC_LIBRARIAN = "synthetic.librarian";
const SYNTHETIC_STUDENT = "synthetic.student";
const PASSWORD = process.env.SEED_DEFAULT_PASSWORD ?? "FarabiDev2026!";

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

async function loginAs(page: Page, username: string) {
  await page.goto("/");
  await page.getByTestId("login-username").fill(username);
  await page.getByTestId("login-password").fill(PASSWORD);
  await page.getByTestId("login-submit").click();
}

function makeCatalogMaterial(pageNum: number, index: number) {
  const suffix = String(pageNum).padStart(4, "0");
  const idx = String(index).padStart(2, "0");
  return {
    schoolMaterialId: `11111111-1111-4111-8111-${suffix}000000${idx}`,
    catalogRecordId: `22222222-2222-4222-8222-${suffix}000000${idx}`,
    isbn: null,
    title: `Sentetik Katalog Eseri S${pageNum}-${index}`,
    author: "Sentetik Yazar",
    publisher: "Sentetik Yayınevi",
    publicationYear: 2024,
    editionNumber: 1,
    deweyCode: "813",
    pageCount: 220,
    language: "tr",
    materialType: "book",
    hasCover: false,
    coverVersion: null,
    isLoanable: true,
    totalCopies: 2,
    availableCopies: 1,
    loanedCopies: 1,
    shelfSummary: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

async function assertNoHorizontalOverflow(page: Page, label: string) {
  await expect
    .poll(
      async () =>
        page.evaluate(() => ({
          overflow:
            document.documentElement.scrollWidth - window.innerWidth,
        })),
      { message: `Horizontal overflow detected on ${label}` },
    )
    .toEqual({ overflow: 0 });
}

test.describe("PaginationControls E2E & Accessibility", () => {
  test("staff catalog supports First, Last, Jump-to-Page (Enter & Git), clamping, filter reset, shrink clamp, and Axe contrast across themes", async ({
    page,
  }) => {
    test.setTimeout(60_000);

    let activeTotalPages = 58;
    let activeTotal = 1450;
    const requestedPages: number[] = [];

    await page.route(/\/api\/v1\/catalog(\?.*)?$/, (route) => {
      const url = new URL(route.request().url());
      const reqPage = Number(url.searchParams.get("page") ?? "1");
      const reqLimit = Number(url.searchParams.get("limit") ?? "25");
      requestedPages.push(reqPage);
      const items =
        reqPage <= activeTotalPages
          ? [makeCatalogMaterial(reqPage, 1), makeCatalogMaterial(reqPage, 2)]
          : [];
      return route.fulfill({
        json: {
          items,
          meta: {
            page: reqPage,
            limit: reqLimit,
            total: activeTotal,
            totalPages: activeTotalPages,
          },
        },
      });
    });

    await page.setViewportSize({ width: 1366, height: 768 });
    await loginAs(page, SYNTHETIC_LIBRARIAN);
    await page.getByTestId("nav-catalog").click();

    const nav = page.getByTestId("pagination-controls");
    const firstBtn = nav.getByTestId("pagination-first");
    const prevBtn = nav.getByTestId("pagination-prev");
    const nextBtn = nav.getByTestId("pagination-next");
    const lastBtn = nav.getByTestId("pagination-last");
    const status = nav.getByTestId("pagination-status");
    const jumpInput = nav.getByTestId("pagination-jump-input");
    const jumpSubmit = nav.getByTestId("pagination-jump-submit");

    // Page 1 initial state
    await expect(nav).toBeVisible();
    await expect(status).toHaveText("Sayfa 1 / 58");
    await expect(page.getByTestId("catalog-table")).toContainText(
      "Sentetik Katalog Eseri S1-1",
    );
    await expect(firstBtn).toBeDisabled();
    await expect(prevBtn).toBeDisabled();
    await expect(nextBtn).toBeEnabled();
    await expect(lastBtn).toBeEnabled();
    await assertNoHorizontalOverflow(page, "staff-catalog-desktop");

    // Jump to Last Page
    await lastBtn.click();
    await expect(status).toHaveText("Sayfa 58 / 58");
    await expect(page.getByTestId("catalog-table")).toContainText(
      "Sentetik Katalog Eseri S58-1",
    );
    await expect(firstBtn).toBeEnabled();
    await expect(prevBtn).toBeEnabled();
    await expect(nextBtn).toBeDisabled();
    await expect(lastBtn).toBeDisabled();

    // Jump to specific page via input + Enter
    await jumpInput.fill("27");
    await jumpInput.press("Enter");
    await expect(status).toHaveText("Sayfa 27 / 58");
    await expect(page.getByTestId("catalog-table")).toContainText(
      "Sentetik Katalog Eseri S27-1",
    );
    await expect(firstBtn).toBeEnabled();
    await expect(prevBtn).toBeEnabled();
    await expect(nextBtn).toBeEnabled();
    await expect(lastBtn).toBeEnabled();

    // Out-of-range clamp (> totalPages -> totalPages) via Git button
    await jumpInput.fill("999");
    await jumpSubmit.click();
    await expect(status).toHaveText("Sayfa 58 / 58");
    await expect(jumpInput).toHaveValue("58");

    // Empty submission reverts without firing a network request
    const requestCountBeforeEmpty = requestedPages.length;
    await jumpInput.fill("");
    await jumpSubmit.click();
    await expect(jumpInput).toHaveValue("58");
    expect(requestedPages.length).toBe(requestCountBeforeEmpty);

    // Return to First Page
    await firstBtn.click();
    await expect(status).toHaveText("Sayfa 1 / 58");
    await expect(page.getByTestId("catalog-table")).toContainText(
      "Sentetik Katalog Eseri S1-1",
    );
    await expect(firstBtn).toBeDisabled();
    await expect(prevBtn).toBeDisabled();

    // Jump to page 12, then change filter -> resets to page 1
    await jumpInput.fill("12");
    await jumpInput.press("Enter");
    await expect(status).toHaveText("Sayfa 12 / 58");

    await page.getByTestId("catalog-type-filter").selectOption("book");
    await expect(status).toHaveText("Sayfa 1 / 58");
    await expect(page.getByTestId("catalog-table")).toContainText(
      "Sentetik Katalog Eseri S1-1",
    );

    // Shrink clamp: jump to page 10 while server shrinks totalPages to 3 -> clamps to page 3
    activeTotalPages = 3;
    activeTotal = 75;
    await jumpInput.fill("10");
    await jumpInput.press("Enter");
    await expect(status).toHaveText("Sayfa 3 / 3");
    await expect(page.getByTestId("catalog-table")).toContainText(
      "Sentetik Katalog Eseri S3-1",
    );

    // Full Axe check on pagination controls (all rules, paper surface)
    const fullAxe = await new AxeBuilder({ page })
      .include('[data-testid="pagination-controls"]')
      .analyze();
    expect(fullAxe.violations).toEqual([]);

    // Color contrast check across all 3 surfaces x 8 accents on pagination controls
    const lowContrast: string[] = [];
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
        const result = await new AxeBuilder({ page })
          .include('[data-testid="pagination-controls"]')
          .withRules(["color-contrast"])
          .analyze();
        for (const v of result.violations) {
          lowContrast.push(`${surface}/${accent}: ${v.id}`);
        }
      }
    }
    expect(lowContrast).toEqual([]);

    // Mobile narrow viewport check (zero horizontal overflow)
    await page.setViewportSize({ width: 375, height: 812 });
    await assertNoHorizontalOverflow(page, "staff-catalog-mobile-375");
  });

  test("student discover/catalog grid supports jump-to-page and passes Axe on mobile", async ({
    page,
  }) => {
    await page.route(/\/api\/v1\/catalog(\?.*)?$/, (route) => {
      const url = new URL(route.request().url());
      const reqPage = Number(url.searchParams.get("page") ?? "1");
      const reqLimit = Number(url.searchParams.get("limit") ?? "25");
      return route.fulfill({
        json: {
          items: [makeCatalogMaterial(reqPage, 1)],
          meta: {
            page: reqPage,
            limit: reqLimit,
            total: 1250,
            totalPages: 50,
          },
        },
      });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await loginAs(page, SYNTHETIC_STUDENT);
    await expect(page.getByTestId("student-reading-home")).toBeVisible();
    await page.getByTestId("bottom-nav-browse").click();

    const nav = page.getByTestId("pagination-controls");
    await expect(nav).toBeVisible();
    await expect(nav.getByTestId("pagination-status")).toHaveText(
      "Sayfa 1 / 50",
    );

    await nav.getByTestId("pagination-last").click();
    await expect(nav.getByTestId("pagination-status")).toHaveText(
      "Sayfa 50 / 50",
    );
    await expect(page.getByTestId("catalog-table")).toContainText(
      "Sentetik Katalog Eseri S50-1",
    );

    await nav.getByTestId("pagination-jump-input").fill("15");
    await nav.getByTestId("pagination-jump-input").press("Enter");
    await expect(nav.getByTestId("pagination-status")).toHaveText(
      "Sayfa 15 / 50",
    );

    await nav.getByTestId("pagination-first").click();
    await expect(nav.getByTestId("pagination-status")).toHaveText(
      "Sayfa 1 / 50",
    );

    await assertNoHorizontalOverflow(page, "student-discover-mobile-390");
    const axeRes = await new AxeBuilder({ page })
      .include('[data-testid="pagination-controls"]')
      .analyze();
    expect(axeRes.violations).toEqual([]);
  });

  test("kiosk title search supports First, Last, and Jump-to-Page pagination", async ({
    page,
  }) => {
    await page.route(/\/api\/v1\/kiosk\/[^/]+\/search(\?.*)?$/, (route) => {
      const url = new URL(route.request().url());
      const reqPage = Number(url.searchParams.get("page") ?? "1");
      const reqLimit = Number(url.searchParams.get("limit") ?? "24");
      const suffix = String(reqPage).padStart(4, "0");
      return route.fulfill({
        json: {
          schoolCode: "DZC-FARABI-AL",
          items: [
            {
              materialId: `33333333-3333-4333-8333-${suffix}00000001`,
              title: `Kiosk Sentetik Kitap S${reqPage}`,
              author: "Sentetik Yazar",
              deweyCode: "813",
              isbn: null,
              materialType: "book",
              hasCover: false,
              coverVersion: null,
              availableCopies: 1,
              totalCopies: 1,
              shelves: [],
            },
          ],
          total: 1450,
          page: reqPage,
          limit: reqLimit,
          totalPages: 61,
        },
      });
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/?kiosk=DZC-FARABI-AL");

    const nav = page.getByTestId("pagination-controls");
    await expect(nav).toBeVisible();
    await expect(nav.getByTestId("pagination-status")).toHaveText(
      "Sayfa 1 / 61",
    );

    await nav.getByTestId("pagination-last").click();
    await expect(nav.getByTestId("pagination-status")).toHaveText(
      "Sayfa 61 / 61",
    );
    await expect(page.getByTestId("kiosk-result-card").first()).toContainText(
      "Kiosk Sentetik Kitap S61",
    );

    await nav.getByTestId("pagination-jump-input").fill("10");
    await nav.getByTestId("pagination-jump-input").press("Enter");
    await expect(nav.getByTestId("pagination-status")).toHaveText(
      "Sayfa 10 / 61",
    );
    await expect(page.getByTestId("kiosk-result-card").first()).toContainText(
      "Kiosk Sentetik Kitap S10",
    );

    await nav.getByTestId("pagination-first").click();
    await expect(nav.getByTestId("pagination-status")).toHaveText(
      "Sayfa 1 / 61",
    );

    const axeRes = await new AxeBuilder({ page })
      .include('[data-testid="pagination-controls"]')
      .analyze();
    expect(axeRes.violations).toEqual([]);
  });
});
