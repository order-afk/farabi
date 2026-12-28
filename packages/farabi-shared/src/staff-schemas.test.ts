import { describe, expect, it } from "vitest";
import { USER_ROLES } from "./constants";
import { AUDIT_ACTION_LABELS_TR } from "./reports-schemas";
import {
  STAFF_ROLES,
  createStaffSchema,
  staffAccountsListQuerySchema,
  updateStaffSchema,
} from "./staff-schemas";

const valid = {
  fullName: "Sentetik Görevli",
  username: "sentetik.gorevli",
  role: "librarian",
};

describe("staff-schemas", () => {
  it("creates administrators, librarians and duty students, and no other role", () => {
    for (const role of USER_ROLES) {
      expect(createStaffSchema.safeParse({ ...valid, role }).success, role).toBe(
        (STAFF_ROLES as readonly string[]).includes(role),
      );
    }
    expect([...STAFF_ROLES].sort()).toEqual([
      "librarian",
      "school_admin",
      "student_assistant",
    ]);
  });

  it("asks for the role instead of assuming one", () => {
    const { role: _role, ...withoutRole } = valid;
    const result = createStaffSchema.safeParse(withoutRole);
    expect(result.error?.issues[0]?.message).toBe("Görev seçilmelidir.");
  });

  it("tidies names like those of teachers and refuses a national ID number in them", () => {
    expect(
      createStaffSchema.parse({
        ...valid,
        fullName: "  Sentetik   Işık ",
        username: " Sentetik.ISIK ",
      }),
    ).toEqual({
      fullName: "Sentetik Işık",
      username: "sentetik.isik",
      role: "librarian",
    });
    for (const input of [
      { ...valid, username: "12345678901" },
      { ...valid, fullName: "Sentetik Görevli 12345678901" },
    ]) {
      expect(createStaffSchema.safeParse(input).success).toBe(false);
    }
  });

  it("changes nothing but whether the account is active", () => {
    expect(updateStaffSchema.parse({ isActive: false })).toEqual({ isActive: false });
    for (const input of [{}, { isActive: "false" }, { isActive: true, role: "school_admin" }]) {
      expect(updateStaffSchema.safeParse(input).success).toBe(false);
    }
  });

  it("lists active and inactive accounts unless asked otherwise", () => {
    expect(staffAccountsListQuerySchema.parse({}).isActive).toBe("all");
    expect(staffAccountsListQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
  });

  it("names every staff account action in Turkish for the audit list", () => {
    for (const action of [
      "STAFF_CREATED",
      "STAFF_DEACTIVATED",
      "STAFF_REACTIVATED",
      "STAFF_PASSWORD_RESET",
      "SCHOOL_ADMIN_BOOTSTRAPPED",
      "SCHOOL_ADMIN_RECOVERED",
    ]) {
      expect(AUDIT_ACTION_LABELS_TR[action], action).toBeTruthy();
    }
  });
});
