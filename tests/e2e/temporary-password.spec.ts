import { expect, test } from "./fixtures";
import {
  DEFAULT_E2E_PASSWORD,
  loginAsStaff,
  loginAsTeacher,
} from "./auth-helpers";

test.describe("FARABİ temporary password lock E2E", () => {
  test("a duty student changes the password first, then gets only the desk", async ({
    page,
  }) => {
    // The shared demo account keeps its password: only the flag and the change itself are played here.
    let session: { accessToken: string; user: Record<string, unknown> };
    await page.route("**/api/v1/auth/login", async (route) => {
      const res = await route.fetch();
      session = (await res.json()) as typeof session;
      await route.fulfill({
        response: res,
        json: {
          ...session,
          user: { ...session.user, mustChangePassword: true },
        },
      });
    });
    await page.route("**/api/v1/auth/change-password", (route) =>
      route.fulfill({ json: session }),
    );
    const refused: string[] = [];
    page.on("response", (res) => {
      if (res.status() === 403) refused.push(res.url());
    });

    await page.goto("/");
    await loginAsStaff(page, "synthetic.student.assistant", DEFAULT_E2E_PASSWORD);
    await expect(page.getByTestId("temporary-password-page")).toBeVisible();
    await expect(page.getByTestId("nav-circulation")).toHaveCount(0);

    await page.getByTestId("change-password-current").fill("SentetikGecici1!");
    await page.getByTestId("change-password-new").fill("SentetikYeni2026!");
    await page.getByTestId("change-password-confirm").fill("SentetikYeni2026!");
    await page.getByTestId("change-password-submit").click();

    await expect(page.getByTestId("shell-role-badge")).toHaveText(
      "Görevli Öğrenci",
    );
    await expect(page.getByTestId("nav-circulation")).toBeVisible();
    await expect(page.getByTestId("nav-loans")).toHaveCount(0);
    expect(refused).toEqual([]);
  });

  test("a teacher reset during an open session locks it at the next request", async ({
    page,
  }) => {
    await page.goto("/");
    await loginAsTeacher(page, "synthetic.teacher", DEFAULT_E2E_PASSWORD);
    await expect(page.getByTestId("shell-role-badge")).toHaveText("Öğretmen");

    await page.route("**/api/v1/catalog*", (route) =>
      route.fulfill({
        status: 403,
        json: {
          error: {
            code: "PASSWORD_CHANGE_REQUIRED",
            message:
              "Devam etmek için önce geçici parolanızı değiştirmeniz gerekiyor.",
          },
        },
      }),
    );
    await page.getByTestId("nav-browse").click();
    await expect(page.getByTestId("temporary-password-page")).toBeVisible();
    await expect(page.getByTestId("nav-browse")).toHaveCount(0);

    await page.getByTestId("logout-button").click();
    await expect(page.getByTestId("login-tab-staff")).toBeVisible();
  });
});
