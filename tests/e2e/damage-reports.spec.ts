import AxeBuilder from "@axe-core/playwright";
import { loginAsStaff } from "./auth-helpers";
import { expect, test } from "./fixtures";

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

test.describe("Damage Reporting & Resolution Workflow (damage_reports) E2E", () => {
  test("creates, filters, inspects, repairs, withdraws damage reports, checks 3x8 contrast, printable summary & PDF", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const runId = String(Date.now()).slice(-6);
    await page.goto("/");

    // Prepare isolated copies via API
    const loginRes = await page.request.post("/api/v1/auth/login", {
      data: {
        username: "synthetic.librarian",
        password: process.env.SEED_DEFAULT_PASSWORD ?? "FarabiDev2026!",
      },
    });
    expect(loginRes.ok()).toBe(true);
    const { accessToken } = (await loginRes.json()) as { accessToken: string };
    const authHeaders = { authorization: `Bearer ${accessToken}` };

    const postJson = async (url: string, data: object) => {
      const res = await page.request.post(url, { data, headers: authHeaders });
      expect(res.ok(), await res.text()).toBe(true);
      return (await res.json()) as { id: string; schoolMaterialId: string };
    };

    const unitsRes = await page.request.get("/api/v1/units", {
      headers: authHeaders,
    });
    const unitId = (
      (await unitsRes.json()) as {
        items: Array<{ id: string; isActive: boolean }>;
      }
    ).items.find((u) => u.isActive)!.id;

    const repairTitle = `E2E Hasar Onarım ${runId}`;
    const withdrawTitle = `E2E Hasar Ayıklama ${runId}`;
    const repairAsset = `HSR-${runId}-1`;
    const withdrawAsset = `HSR-${runId}-2`;

    const mat1 = await postJson("/api/v1/materials", {
      title: repairTitle,
      author: "Sentetik Yazar",
      materialType: "book",
    });
    await postJson("/api/v1/copies", {
      schoolMaterialId: mat1.schoolMaterialId,
      unitId,
      assetNumber: repairAsset,
    });

    const mat2 = await postJson("/api/v1/materials", {
      title: withdrawTitle,
      author: "Sentetik Yazar",
      materialType: "book",
    });
    await postJson("/api/v1/copies", {
      schoolMaterialId: mat2.schoolMaterialId,
      unitId,
      assetNumber: withdrawAsset,
    });

    // 1. Sign in as librarian and open Hasar & Onarım
    await loginAsStaff(page, "synthetic.librarian");
    await page.getByTestId("nav-damage-reports").click();
    await expect(page.getByTestId("damage-reports-page")).toBeVisible();

    // 2. Create first damage report via modal
    await page.getByTestId("damage-new-report-btn").click();
    const createDialog = page.getByTestId("damage-create-dialog");
    await expect(createDialog).toBeVisible();
    await createDialog
      .getByTestId("damage-create-asset-input")
      .fill(repairAsset);
    await createDialog
      .getByTestId("damage-create-severity")
      .selectOption("moderate");
    await createDialog
      .getByTestId("damage-create-type")
      .selectOption("spine_binding");
    await createDialog
      .getByTestId("damage-create-description")
      .fill("Sırt cildi açılmış, yapıştırıcı ile onarım gerekiyor.");
    await createDialog.getByTestId("damage-create-submit").click();

    await expect(createDialog).toHaveCount(0);
    await expect(page.getByTestId("damage-feedback")).toContainText(repairAsset);

    // 3. Filter by status, severity, and search
    await page.getByTestId("damage-filter-status-open").click();
    await page.getByTestId("damage-filter-severity").selectOption("moderate");
    await page.getByTestId("damage-search-input").fill(repairAsset);
    await page.getByTestId("damage-search-submit").click();

    const repairRow = page.getByTestId(`damage-row-${repairAsset}`);
    await expect(repairRow).toBeVisible();
    await expect(repairRow.getByTestId("damage-status-badge")).toHaveText(
      "Açık",
    );

    // 4. Inspect detail modal
    await repairRow.getByTestId("damage-inspect-btn").click();
    const detailDialog = page.getByTestId("damage-detail-dialog");
    await expect(detailDialog).toBeVisible();
    await expect(detailDialog).toContainText(
      "Sırt cildi açılmış, yapıştırıcı ile onarım gerekiyor.",
    );

    // 5. Move from detail modal directly to Resolve dialog -> Onarıma Al
    await detailDialog.getByTestId("damage-detail-resolve-btn").click();
    const resolveDialog = page.getByTestId("damage-resolve-dialog");
    await expect(resolveDialog).toBeVisible();
    await resolveDialog
      .getByTestId("damage-resolve-option-under_repair")
      .check();
    await resolveDialog
      .getByTestId("damage-resolve-notes")
      .fill("Cilt onarım masasına alındı.");
    await resolveDialog.getByTestId("damage-resolve-submit").click();
    await expect(resolveDialog).toHaveCount(0);
    await expect(page.getByTestId("damage-feedback")).toContainText("Onarımda");

    // Switch filter to under_repair and resolve -> Onarıldı
    await page.getByTestId("damage-filter-status-under_repair").click();
    await expect(repairRow).toBeVisible();
    await repairRow.getByTestId("damage-resolve-btn").click();
    await expect(resolveDialog).toBeVisible();
    await resolveDialog.getByTestId("damage-resolve-option-repaired").check();
    await resolveDialog
      .getByTestId("damage-resolve-notes")
      .fill("Sırt cildi onarıldı, rafa iade edildi.");
    await resolveDialog.getByTestId("damage-resolve-submit").click();
    await expect(resolveDialog).toHaveCount(0);
    await expect(page.getByTestId("damage-feedback")).toContainText("onarıldı");

    await page.getByTestId("damage-filter-status-repaired").click();
    await expect(repairRow).toBeVisible();
    await expect(repairRow.getByTestId("damage-status-badge")).toHaveText(
      "Onarıldı",
    );

    // 6. Report damage from MaterialDetailPage and withdraw the copy
    await page.getByTestId("nav-catalog").click();
    await page.getByTestId("catalog-search").fill(withdrawTitle);
    const catalogFound = page.waitForResponse((res) =>
      res.url().includes("/api/v1/catalog"),
    );
    await page.getByTestId("catalog-search-submit").click();
    await catalogFound;
    await page.getByTestId("material-detail-button").first().click();
    await expect(page.getByTestId("material-detail-title")).toHaveText(
      withdrawTitle,
    );

    await page.getByTestId("copy-report-damage-button").first().click();
    await expect(page.getByTestId("damage-create-dialog")).toBeVisible();
    await page
      .getByTestId("damage-create-severity")
      .selectOption("severe");
    await page
      .getByTestId("damage-create-type")
      .selectOption("water_damage");
    await page
      .getByTestId("damage-create-description")
      .fill("Su dökülmesi nedeniyle sayfalar okunamaz durumda.");
    await page.getByTestId("damage-create-submit").click();
    await expect(page.getByTestId("material-action-success")).toContainText(
      withdrawAsset,
    );
    await expect(page.getByTestId("copies-table")).toContainText("Hasarlı");

    // Jump directly to Hasar & Onarım via Hasarı Yönet and withdraw
    await page.getByTestId("copy-manage-damage-button").first().click();
    await expect(page.getByTestId("damage-reports-page")).toBeVisible();
    const withdrawRow = page.getByTestId(`damage-row-${withdrawAsset}`);
    await expect(withdrawRow).toBeVisible();

    await withdrawRow.getByTestId("damage-resolve-btn").click();
    await page.getByTestId("damage-resolve-option-withdrawn").check();
    await page
      .getByTestId("damage-resolve-notes")
      .fill("Kullanılamaz durumda olduğu için ayıklandı.");
    await page.getByTestId("damage-resolve-submit").click();
    await expect(withdrawRow.getByTestId("damage-status-badge")).toHaveText(
      "Ayıklandı",
    );

    // 7. WCAG AA color-contrast check across all 3 surfaces x 8 accents
    const contrastFailures: string[] = [];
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
        const { violations } = await new AxeBuilder({ page })
          .include('[data-testid="damage-reports-page"]')
          .withRules(["color-contrast"])
          .analyze();
        for (const v of violations) {
          for (const node of v.nodes) {
            contrastFailures.push(`${surface}/${accent}: ${node.html}`);
          }
        }
      }
    }
    expect(contrastFailures).toEqual([]);

    // Restore default surface
    await page.evaluate(() => {
      const root = document.documentElement;
      root.dataset.surface = "paper";
      root.dataset.accent = "terracotta";
      root.dataset.theme = "light";
      root.classList.remove("dark");
    });

    // 8. ReportsPage -> Hasar & Onarım tab: printable header + PDF download
    await page.getByTestId("nav-reports").click();
    await page.getByTestId("reports-tab-damage").click();
    await expect(page.getByTestId("damage-report-tab-panel")).toBeVisible();
    await expect(page.getByTestId("damage-print-header")).toBeAttached();

    const pdfDownloadPromise = page.waitForEvent("download");
    await page.getByTestId("damage-pdf-btn").click();
    const pdfDownload = await pdfDownloadPromise;
    expect(pdfDownload.suggestedFilename()).toMatch(
      /^farabi-hasar-ozeti-\d{4}-\d{2}-\d{2}\.pdf$/,
    );

    // 9. Kiosk privacy & count invariant: withdrawn copy has 0 available/total and zero notes leaked
    const kioskRes = await page.request.get(
      `/api/v1/kiosk/DZC-FARABI-AL/search?q=${encodeURIComponent(withdrawTitle)}`,
    );
    expect(kioskRes.ok()).toBe(true);
    const kioskBody = await kioskRes.text();
    expect(kioskBody).not.toContain("Su dökülmesi");
    expect(kioskBody).not.toContain("Kullanılamaz durumda");
    const kioskJson = JSON.parse(kioskBody) as {
      items: Array<{ availableCopies: number; totalCopies: number }>;
    };
    expect(kioskJson.items[0]?.availableCopies).toBe(0);
    expect(kioskJson.items[0]?.totalCopies).toBe(0);
  });
});
