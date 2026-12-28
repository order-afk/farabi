import { expect, type Page } from "@playwright/test";

export const DEFAULT_E2E_PASSWORD =
  process.env.SEED_DEFAULT_PASSWORD ?? "FarabiDev2026!";

export const DEFAULT_STUDENT_SCHOOL_NUMBER =
  process.env.SEED_STUDENT_SCHOOL_NUMBER ?? "SYN-0901";

export const DEFAULT_STUDENT_CARD_CODE =
  process.env.SEED_STUDENT_CARD_CODE ?? "246810";

export async function loginAsStaff(
  page: Page,
  username: string,
  password = DEFAULT_E2E_PASSWORD,
): Promise<void> {
  await page.getByTestId("login-tab-staff").click();
  await expect(page.getByTestId("login-tab-staff")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByTestId("login-username").fill(username);
  await page.getByTestId("login-password").fill(password);
  await page.getByTestId("login-submit").click();
}

export async function loginAsTeacher(
  page: Page,
  username = "synthetic.teacher",
  password = DEFAULT_E2E_PASSWORD,
): Promise<void> {
  await page.getByTestId("login-tab-teacher").click();
  await expect(page.getByTestId("login-tab-teacher")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByTestId("login-username").fill(username);
  await page.getByTestId("login-password").fill(password);
  await page.getByTestId("login-submit").click();
}

export async function loginAsStudent(
  page: Page,
  schoolNumber = DEFAULT_STUDENT_SCHOOL_NUMBER,
  cardCode = DEFAULT_STUDENT_CARD_CODE,
): Promise<void> {
  await page.getByTestId("login-tab-student").click();
  await expect(page.getByTestId("login-tab-student")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByTestId("login-school-number").fill(schoolNumber);
  await page.getByTestId("login-card-code").fill(cardCode);
  await page.getByTestId("login-submit").click();
}
