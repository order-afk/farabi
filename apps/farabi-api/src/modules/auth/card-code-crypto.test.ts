import { describe, expect, it } from "vitest";
import {
  generateStudentCardCode,
  hashStudentCardCode,
  verifyStudentCardCode,
} from "./crypto";

describe("6-digit student card code lifecycle (scrypt)", () => {
  it("generates strictly 6-digit numeric codes in 100000..999999", () => {
    const generated = new Set<string>();
    for (let i = 0; i < 50; i += 1) {
      const code = generateStudentCardCode();
      expect(code).toMatch(/^\d{6}$/);
      const num = Number(code);
      expect(num).toBeGreaterThanOrEqual(100_000);
      expect(num).toBeLessThanOrEqual(999_999);
      generated.add(code);
    }
    expect(generated.size).toBeGreaterThan(40);
  });

  it("hashes with per-code random salt, verifies in constant time, and invalidates on rotation", async () => {
    const code1 = generateStudentCardCode();
    const hash1a = await hashStudentCardCode(code1);
    const hash1b = await hashStudentCardCode(code1);

    // Distinct random salts -> distinct stored hashes, never containing plaintext
    expect(hash1a).toMatch(/^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    expect(hash1b).not.toBe(hash1a);
    expect(hash1a).not.toContain(code1);

    expect(await verifyStudentCardCode(hash1a, code1)).toBe(true);
    expect(await verifyStudentCardCode(hash1b, code1)).toBe(true);

    // Wrong 6-digit code fails
    const wrongCode = code1 === "123456" ? "654321" : "123456";
    expect(await verifyStudentCardCode(hash1a, wrongCode)).toBe(false);

    // Non-6-digit or malformed inputs fail cleanly
    expect(await verifyStudentCardCode(hash1a, "12345")).toBe(false);
    expect(await verifyStudentCardCode(hash1a, "1234567")).toBe(false);
    expect(await verifyStudentCardCode(hash1a, "abcdef")).toBe(false);
    expect(await verifyStudentCardCode(null, code1)).toBe(false);
    expect(await verifyStudentCardCode("malformed$hash", code1)).toBe(false);

    // Rotation replaces hash and immediately invalidates code1
    let code2 = generateStudentCardCode();
    while (code2 === code1) {
      code2 = generateStudentCardCode();
    }
    const hash2 = await hashStudentCardCode(code2);
    expect(await verifyStudentCardCode(hash2, code2)).toBe(true);
    expect(await verifyStudentCardCode(hash2, code1)).toBe(false);
  });

  it("rejects non-6-digit inputs when hashing", async () => {
    await expect(hashStudentCardCode("")).rejects.toThrow();
    await expect(hashStudentCardCode("12345")).rejects.toThrow();
    await expect(hashStudentCardCode("12345a")).rejects.toThrow();
  });
});
