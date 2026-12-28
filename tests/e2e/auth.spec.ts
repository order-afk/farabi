import { expect, test, type Page } from "./fixtures";
import {
  DEFAULT_E2E_PASSWORD,
  DEFAULT_STUDENT_CARD_CODE,
  DEFAULT_STUDENT_SCHOOL_NUMBER,
  loginAsStaff,
  loginAsStudent,
  loginAsTeacher,
} from "./auth-helpers";

const SYNTHETIC_LIBRARIAN_USERNAME = "synthetic.librarian";
const SYNTHETIC_ASSISTANT_USERNAME = "synthetic.student.assistant";
const SYNTHETIC_TEACHER_USERNAME = "synthetic.teacher";

const PILOT_SCHOOL = { code: "DZC-FARABI-AL", name: "Farabi Anadolu Lisesi" };
const SECOND_SCHOOL = { code: "SYN-IKINCI-AL", name: "Sentetik İkinci Lise" };

/** Opens the login page of a server with these schools, whichever ones the test database holds. */
async function openLoginWithSchools(
  page: Page,
  schools: { code: string; name: string }[],
): Promise<void> {
  await page.route("**/api/v1/auth/schools", (route) =>
    route.fulfill({ json: { schools } }),
  );
  const answered = page.waitForResponse("**/api/v1/auth/schools");
  await page.goto("/");
  await (await answered).finished();
}

test.describe("FARABİ 3-Tab Authentication & Session Lifecycle E2E", () => {
  test("supports keyboard navigation across 3 login tabs (Görevli, Öğretmen, Öğrenci)", async ({
    page,
  }) => {
    await openLoginWithSchools(page, [PILOT_SCHOOL]);
    await expect(
      page.getByRole("heading", { name: "FARABİ — Bilgiyle Geleceğe" }),
    ).toBeVisible();

    const staffTab = page.getByTestId("login-tab-staff");
    const teacherTab = page.getByTestId("login-tab-teacher");
    const studentTab = page.getByTestId("login-tab-student");

    await expect(staffTab).toHaveAttribute("aria-selected", "true");
    await expect(teacherTab).toHaveAttribute("aria-selected", "false");
    await expect(studentTab).toHaveAttribute("aria-selected", "false");

    const staffPanelId = await staffTab.getAttribute("aria-controls");
    const teacherPanelId = await teacherTab.getAttribute("aria-controls");
    const studentPanelId = await studentTab.getAttribute("aria-controls");
    expect(staffPanelId).toBeTruthy();
    expect(teacherPanelId).toBeTruthy();
    expect(studentPanelId).toBeTruthy();

    await staffTab.focus();
    await page.keyboard.press("ArrowRight");
    await expect(teacherTab).toHaveAttribute("aria-selected", "true");
    await expect(teacherTab).toBeFocused();
    await expect(page.getByTestId("login-panel-teacher")).toHaveAttribute(
      "id",
      teacherPanelId!,
    );

    await page.keyboard.press("ArrowRight");
    await expect(studentTab).toHaveAttribute("aria-selected", "true");
    await expect(studentTab).toBeFocused();
    await expect(page.getByTestId("login-panel-student")).toHaveAttribute(
      "id",
      studentPanelId!,
    );
    await expect(page.getByTestId("login-school-number")).toBeVisible();
    await expect(page.getByTestId("login-card-code")).toBeVisible();
    // Single-school default hides the school selector
    await expect(page.getByTestId("login-student-school")).toHaveCount(0);

    await page.keyboard.press("Home");
    await expect(staffTab).toHaveAttribute("aria-selected", "true");
    await expect(staffTab).toBeFocused();
    await expect(page.getByTestId("login-panel-staff")).toHaveAttribute(
      "id",
      staffPanelId!,
    );

    await page.keyboard.press("End");
    await expect(studentTab).toHaveAttribute("aria-selected", "true");
    await expect(studentTab).toBeFocused();

    await page.keyboard.press("ArrowLeft");
    await expect(teacherTab).toHaveAttribute("aria-selected", "true");
    await expect(teacherTab).toBeFocused();
  });

  test("asks a student for the school only when the server has several, and signs in to the chosen one", async ({
    page,
  }) => {
    await openLoginWithSchools(page, [PILOT_SCHOOL, SECOND_SCHOOL]);
    await page.getByTestId("login-tab-student").click();
    const school = page.getByTestId("login-student-school");
    await expect(school).toBeVisible();
    await expect(school.locator("option")).toHaveText([
      PILOT_SCHOOL.name,
      SECOND_SCHOOL.name,
    ]);

    const sentSchoolCode = async () => {
      const request = page.waitForRequest("**/api/v1/auth/student-card-login");
      await loginAsStudent(page);
      const body = (await request).postDataJSON() as { schoolCode?: string };
      return body.schoolCode;
    };

    // The server does not know the second school, so the same card is refused there.
    await school.selectOption(SECOND_SCHOOL.code);
    expect(await sentSchoolCode()).toBe(SECOND_SCHOOL.code);
    await expect(page.getByTestId("login-error")).toBeVisible();

    await school.selectOption(PILOT_SCHOOL.code);
    expect(await sentSchoolCode()).toBe(PILOT_SCHOOL.code);
    await expect(page.getByTestId("shell-role-badge")).toHaveText("Öğrenci");
  });

  test("rejects invalid password in Turkish, logs in librarian, persists session across reload, and logs out cleanly", async ({
    page,
  }) => {
    await page.goto("/");
    await loginAsStaff(page, SYNTHETIC_LIBRARIAN_USERNAME, "YanlisSifre999!");

    const errorAlert = page.getByTestId("login-error");
    await expect(errorAlert).toBeVisible();
    await expect(errorAlert).toHaveAttribute("role", "alert");
    await expect(errorAlert).toContainText("hatalı");

    await loginAsStaff(
      page,
      SYNTHETIC_LIBRARIAN_USERNAME,
      DEFAULT_E2E_PASSWORD,
    );

    await expect(page.getByTestId("shell-school-name")).toContainText(
      "Farabi Anadolu Lisesi",
    );
    await expect(page.getByTestId("shell-role-badge")).toHaveText(
      "Kütüphaneci",
    );
    await expect(page.getByTestId("nav-librarian-mode")).toBeVisible();

    const localStorageKeys = await page.evaluate(() =>
      Object.keys(window.localStorage),
    );
    expect(localStorageKeys).not.toContain("accessToken");
    expect(localStorageKeys).not.toContain("refreshToken");

    await page.reload();
    await expect(page.getByTestId("shell-school-name")).toContainText(
      "Farabi Anadolu Lisesi",
    );
    await expect(page.getByTestId("shell-role-badge")).toHaveText(
      "Kütüphaneci",
    );

    await page.getByTestId("logout-button").click();
    await expect(page.getByTestId("login-tab-staff")).toBeVisible();

    await page.reload();
    await expect(page.getByTestId("login-tab-staff")).toBeVisible();
    await expect(page.getByTestId("shell-role-badge")).toHaveCount(0);
  });

  test("logs in student_assistant on Görevli tab, teacher on Öğretmen tab, and student on Öğrenci tab with generic errors", async ({
    page,
  }) => {
    await page.goto("/");

    // 1. student_assistant logs in under Görevli tab and keeps circulation desk access
    await loginAsStaff(
      page,
      SYNTHETIC_ASSISTANT_USERNAME,
      DEFAULT_E2E_PASSWORD,
    );
    await expect(page.getByTestId("shell-role-badge")).toHaveText(
      "Görevli Öğrenci",
    );
    await expect(page.getByTestId("nav-circulation")).toBeVisible();
    await page.getByTestId("logout-button").click();
    await expect(page.getByTestId("login-tab-staff")).toBeVisible();

    // 2. Wrong tab scope rejected generically (teacher cannot use Görevli tab)
    await loginAsStaff(page, SYNTHETIC_TEACHER_USERNAME, DEFAULT_E2E_PASSWORD);
    await expect(page.getByTestId("login-error")).toBeVisible();
    await expect(page.getByTestId("login-error")).toContainText("hatalı");

    // 3. Teacher logs in under Öğretmen tab
    await loginAsTeacher(
      page,
      SYNTHETIC_TEACHER_USERNAME,
      DEFAULT_E2E_PASSWORD,
    );
    await expect(page.getByTestId("shell-role-badge")).toHaveText("Öğretmen");
    await page.getByTestId("logout-button").click();

    // 4. Student generic errors for wrong card code & unknown school number
    await loginAsStudent(page, DEFAULT_STUDENT_SCHOOL_NUMBER, "000000");
    const wrongCodeMsg = await page.getByTestId("login-error").textContent();
    expect(wrongCodeMsg).toBeTruthy();

    await loginAsStudent(page, "YOK-9999", "000000");
    const unknownSchoolNumMsg = await page
      .getByTestId("login-error")
      .textContent();
    expect(unknownSchoolNumMsg).toBe(wrongCodeMsg);

    // 5. Valid student card login opens read-only portal without password prompt
    await loginAsStudent(
      page,
      DEFAULT_STUDENT_SCHOOL_NUMBER,
      DEFAULT_STUDENT_CARD_CODE,
    );
    await expect(page.getByTestId("shell-role-badge")).toHaveText("Öğrenci");
    await expect(page.getByTestId("student-read-books-page")).toBeVisible();
    await expect(page.getByTestId("change-password-button")).toHaveCount(0);
    await expect(page.getByTestId("temporary-password-page")).toHaveCount(0);
  });
});
