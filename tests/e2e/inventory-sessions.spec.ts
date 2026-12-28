import AxeBuilder from "@axe-core/playwright";
import { loginAsStaff } from "./auth-helpers";
import { expect, test, type Page } from "./fixtures";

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

async function scan(page: Page, code: string) {
  await page.keyboard.type(code, { delay: 3 });
  await page.keyboard.press("Enter");
}

test.describe("Physical Inventory Count (inventory_sessions) E2E", () => {
  test("full start -> Turkish-Q scan -> pause/resume -> review -> reconcile -> close -> PDF flow", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const runId = String(Date.now()).slice(-6);
    await page.goto("/");

    // Prepare isolated shelves & copies via API
    const login = await page.request.post("/api/v1/auth/login", {
      data: {
        username: "synthetic.librarian",
        password: process.env.SEED_DEFAULT_PASSWORD ?? "FarabiDev2026!",
      },
    });
    const { accessToken } = (await login.json()) as { accessToken: string };
    const authHeaders = { authorization: `Bearer ${accessToken}` };

    const postJson = async (url: string, data: object) => {
      const res = await page.request.post(url, { data, headers: authHeaders });
      expect(res.ok(), await res.text()).toBe(true);
      return (await res.json()) as { id: string; schoolMaterialId: string };
    };

    const unitsRes = await page.request.get("/api/v1/units", { headers: authHeaders });
    const unitId = (
      (await unitsRes.json()) as { items: Array<{ id: string; isActive: boolean }> }
    ).items.find((u) => u.isActive)!.id;

    const shelf1Code = `SY1${runId}`;
    const shelf2Code = `SY2${runId}`;
    const shelf1 = await postJson("/api/v1/inventory/shelves", {
      libraryUnitId: unitId,
      code: shelf1Code,
      label: "Sayım Rafı 1",
    });
    const shelf2 = await postJson("/api/v1/inventory/shelves", {
      libraryUnitId: unitId,
      code: shelf2Code,
      label: "Sayım Rafı 2",
    });

    const mat1 = await postJson("/api/v1/materials", {
      title: `E2E Sayım Eşleşen ${runId}`,
      author: "Sentetik Yazar",
      materialType: "book",
    });
    const mat2 = await postJson("/api/v1/materials", {
      title: `E2E Sayım Eksik ${runId}`,
      author: "Sentetik Yazar",
      materialType: "book",
    });
    const mat3 = await postJson("/api/v1/materials", {
      title: `E2E Sayım Yanlış Raf ${runId}`,
      author: "Sentetik Yazar",
      materialType: "book",
    });

    const mat4 = await postJson("/api/v1/materials", {
      title: `E2E Sayım Ödünçte ${runId}`,
      author: "Sentetik Yazar",
      materialType: "book",
    });

    const foundAsset = `SYM-${runId}-1`;
    const missingAsset = `SYM-${runId}-2`;
    const misplacedAsset = `SYM-${runId}-3`;
    const loanedAsset = `SYM-${runId}-4`;
    await postJson("/api/v1/copies", {
      schoolMaterialId: mat1.schoolMaterialId,
      unitId,
      shelfLocationId: shelf1.id,
      assetNumber: foundAsset,
    });
    await postJson("/api/v1/copies", {
      schoolMaterialId: mat2.schoolMaterialId,
      unitId,
      shelfLocationId: shelf1.id,
      assetNumber: missingAsset,
    });
    await postJson("/api/v1/copies", {
      schoolMaterialId: mat3.schoolMaterialId,
      unitId,
      shelfLocationId: shelf2.id,
      assetNumber: misplacedAsset,
    });
    await postJson("/api/v1/copies", {
      schoolMaterialId: mat4.schoolMaterialId,
      unitId,
      shelfLocationId: shelf1.id,
      assetNumber: loanedAsset,
    });
    await postJson("/api/v1/circulation/checkout", {
      schoolNumber: "SYN-0901",
      assetNumber: loanedAsset,
    });

    // Sign in and open Envanter Sayımı
    await loginAsStaff(page, "synthetic.librarian");
    await page.getByTestId("nav-inventory-count").click();
    await expect(page.getByTestId("inventory-sessions-page")).toBeVisible();

    // Start shelf-scoped session
    await page.getByTestId("inventory-new-session-btn").click();
    const createDialog = page.getByRole("dialog", {
      name: "Yeni Envanter Sayımı Başlat",
    });
    await expect(createDialog).toBeVisible();
    await createDialog
      .getByTestId("inventory-create-title-input")
      .fill(`E2E Yıl Sonu ${runId}`);
    await createDialog.getByTestId("inventory-scope-shelf").check();
    await createDialog
      .getByTestId("inventory-create-shelf-select")
      .selectOption({ value: shelf1.id });
    await createDialog.getByTestId("inventory-create-submit").click();

    await expect(page.getByTestId("inventory-workspace")).toBeVisible();
    await expect(page.getByTestId("inventory-session-status-badge")).toHaveText(
      "Devam Ediyor",
    );

    // 1. Scan matched copy using Turkish-Q `*` separator
    await page.getByTestId("inventory-scan-input").click();
    await scan(page, foundAsset.replace(/-/g, "*"));
    await expect(page.getByTestId("inventory-scan-banner")).toContainText(
      "Rafta Eşleşti",
    );
    await expect(page.getByTestId("inventory-kpi-found")).toContainText("1");

    // 2. Duplicate scan
    await scan(page, foundAsset);
    await expect(page.getByTestId("inventory-scan-banner")).toContainText(
      "Mükerrer Okutma",
    );

    // 3. Wrong shelf scan
    await scan(page, misplacedAsset);
    await expect(page.getByTestId("inventory-scan-banner")).toContainText(
      "Yanlış Raf",
    );

    // 4. On-loan copy scan (unexpected_status)
    await scan(page, loanedAsset);
    await expect(page.getByTestId("inventory-scan-banner")).toContainText(
      "Beklenmeyen Durum",
    );
    await expect(page.getByTestId("inventory-scan-banner")).toContainText(
      "Ödünçte",
    );

    // 5. Unknown barcode
    await scan(page, `YOK-${runId}-99`);
    await expect(page.getByTestId("inventory-scan-banner")).toContainText(
      "Kayıtsız Barkod",
    );

    // 6. Contrast check across all 3 surfaces x 8 accents on active workspace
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
          .include('[data-testid="inventory-workspace"]')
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

    // 6. Pause and Resume
    await page.getByTestId("inventory-pause-btn").click();
    await expect(page.getByTestId("inventory-session-status-badge")).toHaveText(
      "Duraklatıldı",
    );
    await expect(page.getByTestId("inventory-paused-notice")).toBeVisible();
    await page.getByTestId("inventory-resume-btn").click();
    await expect(page.getByTestId("inventory-session-status-badge")).toHaveText(
      "Devam Ediyor",
    );

    // 7. Review Misplaced tab & explicitly confirm move to shelf
    await page.getByTestId("inventory-tab-misplaced").click();
    await expect(page.getByTestId(`scan-check-${misplacedAsset}`)).toBeVisible();
    await page.getByTestId(`scan-check-${misplacedAsset}`).check();
    await page.getByTestId("inventory-move-shelf-btn").click();
    const reconcileDialog = page.getByRole("dialog", {
      name: "Seçilen Nüshaları Rafa Taşı",
    });
    await expect(reconcileDialog).toBeVisible();
    await reconcileDialog.getByTestId("inventory-reconcile-confirm").click();
    await expect(page.getByTestId("inventory-page-feedback")).toContainText(
      "1 nüsha güncellendi",
    );

    // 8. Missing tab shows missingAsset (we do NOT mutate it before close)
    await page.getByTestId("inventory-tab-missing").click();
    await expect(page.getByTestId("inventory-missing-table")).toContainText(
      missingAsset,
    );

    // 9. Close session via confirmation dialog
    await page.getByTestId("inventory-complete-btn").click();
    const closeDialog = page.getByRole("dialog", {
      name: "Sayım Oturumunu Kapat",
    });
    await expect(closeDialog).toBeVisible();
    await closeDialog.getByTestId("inventory-close-confirm").click();
    await expect(page.getByTestId("inventory-session-status-badge")).toHaveText(
      "Tamamlandı",
    );

    // 10. Download PDF report
    const pdfResponsePromise = page.waitForResponse(
      (res) => res.url().includes("/report/pdf") && res.status() === 200,
    );
    await page.getByTestId("inventory-pdf-btn").click();
    const pdfRes = await pdfResponsePromise;
    expect(pdfRes.headers()["content-type"]).toContain("application/pdf");

    // 11. Verify past session appears in list
    await page.getByTestId("inventory-back-to-list").click();
    await expect(page.getByTestId("inventory-sessions-table")).toContainText(
      `E2E Yıl Sonu ${runId}`,
    );

    // Clean up loan so SYN-0901 stays under active loan limit for subsequent specs
    await postJson("/api/v1/circulation/return", {
      assetNumber: loanedAsset,
      condition: "good",
    });
  });

  test("hides Envanter Sayımı navigation from student_assistant and student", async ({
    page,
  }) => {
    await page.goto("/");
    await loginAsStaff(page, "synthetic.student.assistant");
    await expect(page.getByTestId("nav-inventory-count")).toHaveCount(0);
    await page.getByTestId("logout-button").click();

    await page.getByTestId("login-tab-student").click();
    await page.getByTestId("login-school-number").fill("SYN-0901");
    await page
      .getByTestId("login-card-code")
      .fill(process.env.SEED_STUDENT_CARD_CODE ?? "246810");
    await page.getByTestId("login-submit").click();
    await expect(page.getByTestId("student-read-books-page")).toBeVisible();
    await expect(page.getByTestId("nav-inventory-count")).toHaveCount(0);
  });
});
