import { describe, expect, it } from "vitest";
import {
  authResponseSchema,
  authUserSchema,
  changePasswordRequestSchema,
  isStrongPassword,
  loginRequestSchema,
  loginSchoolsResponseSchema,
  studentCardLoginRequestSchema,
  studentPasswordResetResponseSchema,
  USER_ROLE_LABELS_TR,
} from "./index";

describe("auth-schemas", () => {
  it("validates and trims loginRequestSchema", () => {
    const parsed = loginRequestSchema.parse({
      username: "  synthetic.librarian  ",
      password: "FarabiDev2026!",
    });

    expect(parsed).toEqual({
      username: "synthetic.librarian",
      password: "FarabiDev2026!",
    });
  });

  it("rejects short username or short password with Turkish messages", () => {
    const shortUser = loginRequestSchema.safeParse({
      username: "ab",
      password: "FarabiDev2026!",
    });
    expect(shortUser.success).toBe(false);
    if (!shortUser.success) {
      expect(shortUser.error.issues[0]?.message).toContain("en az 3");
    }

    const shortPass = loginRequestSchema.safeParse({
      username: "librarian",
      password: "short",
    });
    expect(shortPass.success).toBe(false);
    if (!shortPass.success) {
      expect(shortPass.error.issues[0]?.message).toContain("en az 8");
    }
  });

  it("validates authUserSchema and authResponseSchema", () => {
    const user = {
      id: "11111111-1111-4111-8111-111111111111",
      username: "synthetic.librarian",
      fullName: "Sentetik Kütüphaneci (Demo)",
      schoolId: "22222222-2222-4222-8222-222222222222",
      schoolCode: "DZC-FARABI-AL",
      schoolName: "Farabi Anadolu Lisesi",
      role: "librarian" as const,
      permissions: { canManageCatalog: true },
      mustChangePassword: false,
    };

    expect(authUserSchema.parse(user)).toEqual(user);
    expect(
      authResponseSchema.parse({
        accessToken: "eyJhbGciOiJIUzI1NiJ9.payload.sig",
        user,
      }),
    ).toEqual({
      accessToken: "eyJhbGciOiJIUzI1NiJ9.payload.sig",
      user,
    });
    expect(USER_ROLE_LABELS_TR[user.role]).toBe("Kütüphaneci");
  });

  it("validates password policy and changePasswordRequestSchema", () => {
    expect(isStrongPassword("K7mP-4xQ9-Rn2!")).toBe(true);
    expect(isStrongPassword("Farabi2026!")).toBe(true);
    expect(isStrongPassword("Şifre123!")).toBe(true);

    expect(isStrongPassword("Short1!")).toBe(false);
    expect(isStrongPassword("alllowercase123!")).toBe(false);
    expect(isStrongPassword("ALLUPPERCASE123!")).toBe(false);
    expect(isStrongPassword("NoDigitsHere!")).toBe(false);
    expect(isStrongPassword("NoSymbolsHere123")).toBe(false);

    expect(
      changePasswordRequestSchema.safeParse({
        currentPassword: "OldPassword1!",
        newPassword: "NewPassword2!",
      }).success,
    ).toBe(true);

    const samePass = changePasswordRequestSchema.safeParse({
      currentPassword: "SamePassword1!",
      newPassword: "SamePassword1!",
    });
    expect(samePass.success).toBe(false);

    const weakPass = changePasswordRequestSchema.safeParse({
      currentPassword: "OldPassword1!",
      newPassword: "weak",
    });
    expect(weakPass.success).toBe(false);
  });

  it("validates studentPasswordResetResponseSchema", () => {
    const payload = {
      studentId: "11111111-1111-4111-8111-111111111111",
      schoolCode: "DZC-FARABI-AL",
      username: "dzc-farabi-al.1001",
      temporaryPassword: "K7mP-4xQ9-Rn2!",
      createdAccount: true,
    };
    expect(studentPasswordResetResponseSchema.parse(payload)).toEqual(payload);
  });

  it("validates loginScope on loginRequestSchema", () => {
    expect(
      loginRequestSchema.parse({
        username: "synthetic.librarian",
        password: "FarabiDev2026!",
        loginScope: "staff",
      }).loginScope,
    ).toBe("staff");
    expect(
      loginRequestSchema.parse({
        username: "synthetic.teacher",
        password: "FarabiDev2026!",
        loginScope: "teacher",
      }).loginScope,
    ).toBe("teacher");
    expect(
      loginRequestSchema.safeParse({
        username: "synthetic.student",
        password: "FarabiDev2026!",
        loginScope: "student",
      }).success,
    ).toBe(false);
  });

  it("validates studentCardLoginRequestSchema and loginSchoolsResponseSchema", () => {
    expect(
      studentCardLoginRequestSchema.parse({
        schoolNumber: "  SYN-0901  ",
        cardCode: " 246810 ",
        schoolCode: " DZC-FARABI-AL ",
      }),
    ).toEqual({
      schoolNumber: "SYN-0901",
      cardCode: "246810",
      schoolCode: "DZC-FARABI-AL",
    });

    expect(
      studentCardLoginRequestSchema.safeParse({
        schoolNumber: "SYN-0901",
        cardCode: "12345",
      }).success,
    ).toBe(false);
    expect(
      studentCardLoginRequestSchema.safeParse({
        schoolNumber: "SYN-0901",
        cardCode: "12a456",
      }).success,
    ).toBe(false);
    expect(
      studentCardLoginRequestSchema.safeParse({
        schoolNumber: "",
        cardCode: "246810",
      }).success,
    ).toBe(false);

    const schoolsPayload = {
      schools: [{ code: "DZC-FARABI-AL", name: "Farabi Anadolu Lisesi" }],
    };
    expect(loginSchoolsResponseSchema.parse(schoolsPayload)).toEqual(
      schoolsPayload,
    );
  });
});
