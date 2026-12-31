import { describe, expect, it } from "vitest";
import {
  DOS20_SHELF_PRESETS,
  formatShelfSuggestionLabel,
  inferDos20Category,
  inferDos20Preset,
  matchDeweyCodeToRange,
  normalizeDeweyCode,
  rankShelvesForDewey,
  validateAndNormalizeDeweyRange,
} from "./dewey-dos20";

describe("dewey-dos20 (Turkish Millî Kütüphane DOS 20)", () => {
  it("exports all 11 Turkish DOS 20 presets with 810-819 Türk Edebiyatı and 820-899 Dünya Edebiyatı", () => {
    expect(DOS20_SHELF_PRESETS).toHaveLength(11);
    expect(DOS20_SHELF_PRESETS).toContainEqual(
      expect.objectContaining({
        deweyRange: "810-819",
        category: "Türk Edebiyatı",
      }),
    );
    expect(DOS20_SHELF_PRESETS).toContainEqual(
      expect.objectContaining({
        deweyRange: "820-899",
        category: "Dünya Edebiyatı",
      }),
    );
    expect(DOS20_SHELF_PRESETS).toContainEqual(
      expect.objectContaining({
        deweyRange: "000-099",
        category: "Başvuru & Genel",
      }),
    );
    expect(DOS20_SHELF_PRESETS).toContainEqual(
      expect.objectContaining({
        deweyRange: "900-999",
        category: "Tarih, Coğrafya & Biyografi",
      }),
    );

    // Every preset deweyRange must be self-consistent and normalized
    for (const preset of DOS20_SHELF_PRESETS) {
      const parsed = validateAndNormalizeDeweyRange(preset.deweyRange);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.normalized).toBe(preset.deweyRange);
      }
    }
  });

  it("normalizes material Dewey codes including decimals and cutter suffixes", () => {
    expect(normalizeDeweyCode(" 813.01 ")).toBe("813.01");
    expect(normalizeDeweyCode("813 PAM")).toBe("813");
    expect(normalizeDeweyCode("004.678")).toBe("004.678");
    expect(normalizeDeweyCode("891.73/DOS")).toBe("891.73");
    expect(normalizeDeweyCode("")).toBeNull();
    expect(normalizeDeweyCode("   ")).toBeNull();
    expect(normalizeDeweyCode(null)).toBeNull();
    expect(normalizeDeweyCode("ABC")).toBeNull();
    expect(normalizeDeweyCode("81")).toBeNull();
    expect(normalizeDeweyCode("1000")).toBeNull();
  });

  it("validates and normalizes single codes, ranges, decimals, and comma-separated lists", () => {
    const single = validateAndNormalizeDeweyRange(" 813 ");
    expect(single.ok).toBe(true);
    if (single.ok) {
      expect(single.normalized).toBe("813");
      expect(single.segments).toHaveLength(1);
    }

    const range = validateAndNormalizeDeweyRange(" 810 - 819 ");
    expect(range.ok).toBe(true);
    if (range.ok) {
      expect(range.normalized).toBe("810-819");
    }

    const multi = validateAndNormalizeDeweyRange(" 810-819 ,  894.35 , 810-819 ");
    expect(multi.ok).toBe(true);
    if (multi.ok) {
      expect(multi.normalized).toBe("810-819, 894.35");
      expect(multi.segments).toHaveLength(2);
    }

    const sameEndpoints = validateAndNormalizeDeweyRange("813-813");
    expect(sameEndpoints.ok).toBe(true);
    if (sameEndpoints.ok) {
      expect(sameEndpoints.normalized).toBe("813");
    }

    const wide = validateAndNormalizeDeweyRange("500-699");
    expect(wide.ok).toBe(true);
    if (wide.ok) {
      expect(wide.normalized).toBe("500-699");
    }
  });

  it("rejects malformed or reversed Dewey ranges with Turkish error messages", () => {
    const invalidInputs = [
      "",
      "   ",
      "abc",
      "81",
      "1000",
      "813.",
      "813.1.2",
      "810-",
      "-819",
      "820-810",
      "813.50-813.10",
      "810--819",
      "810-815-819",
      "810-819,",
      ",810-819",
      "810-819,,820-829",
      "810-819, invalid",
      "8".repeat(130),
    ];

    for (const bad of invalidInputs) {
      const res = validateAndNormalizeDeweyRange(bad);
      expect(res.ok, `expected "${bad}" to be rejected`).toBe(false);
      if (!res.ok) {
        expect(res.message.length).toBeGreaterThan(5);
      }
    }
  });

  it("infers Turkish DOS 20 category from decimal and integer Dewey codes", () => {
    expect(inferDos20Category("813.01")).toBe("Türk Edebiyatı");
    expect(inferDos20Category("811")).toBe("Türk Edebiyatı");
    expect(inferDos20Category("819.99")).toBe("Türk Edebiyatı");
    expect(inferDos20Category("820")).toBe("Dünya Edebiyatı");
    expect(inferDos20Category("891.73")).toBe("Dünya Edebiyatı");
    expect(inferDos20Category("823.912")).toBe("Dünya Edebiyatı");
    expect(inferDos20Category("004.6")).toBe("Başvuru & Genel");
    expect(inferDos20Category("150")).toBe("Felsefe & Psikoloji");
    expect(inferDos20Category("297")).toBe("Din");
    expect(inferDos20Category("320.5")).toBe("Sosyal Bilimler");
    expect(inferDos20Category("413")).toBe("Dil & Sözlükler");
    expect(inferDos20Category("530.12")).toBe("Temel Bilimler");
    expect(inferDos20Category("621.38")).toBe("Teknoloji & Uygulamalı Bilimler");
    expect(inferDos20Category("759")).toBe("Sanat & Spor");
    expect(inferDos20Category("956.1")).toBe("Tarih, Coğrafya & Biyografi");
    expect(inferDos20Preset("813.01")).toEqual({
      id: "dos20-810",
      deweyRange: "810-819",
      category: "Türk Edebiyatı",
    });
    expect(inferDos20Category("808")).toBeNull();
    expect(inferDos20Category(null)).toBeNull();
    expect(inferDos20Category("not-a-dewey")).toBeNull();
  });

  it("matches decimal Dewey codes against comma-separated rules accurately", () => {
    expect(matchDeweyCodeToRange("894.351", "810-819, 894.35")).not.toBeNull();
    expect(matchDeweyCodeToRange("894.35", "810-819, 894.35")).not.toBeNull();
    expect(matchDeweyCodeToRange("894.36", "810-819, 894.35")).toBeNull();
    expect(matchDeweyCodeToRange("819.99", "810-819")).not.toBeNull();
    expect(matchDeweyCodeToRange("820", "810-819")).toBeNull();
  });

  it("ranks active shelves by specificity (813.01 < 813 < 810-819 < 800-899), excludes inactive shelves, and tie-breaks deterministically by shelf code", () => {
    const shelves = [
      {
        id: "00000000-0000-4000-8000-000000000001",
        code: "A1",
        category: "Genel Edebiyat",
        deweyRange: "800-899",
        isActive: true,
      },
      {
        id: "00000000-0000-4000-8000-000000000002",
        code: "B2",
        category: "Türk Edebiyatı",
        deweyRange: "810-819",
        isActive: true,
      },
      {
        id: "00000000-0000-4000-8000-000000000003",
        code: "B1",
        category: "Türk Edebiyatı",
        deweyRange: "810-819",
        isActive: true,
      },
      {
        id: "00000000-0000-4000-8000-000000000004",
        code: "B10",
        category: "Türk Edebiyatı",
        deweyRange: "810-819",
        isActive: true,
      },
      {
        id: "00000000-0000-4000-8000-000000000005",
        code: "C3",
        category: "Türk Romanı",
        deweyRange: "813",
        isActive: true,
      },
      {
        id: "00000000-0000-4000-8000-000000000006",
        code: "D1",
        category: "Türk Hikâyesi",
        deweyRange: "813.01",
        isActive: true,
      },
      {
        id: "00000000-0000-4000-8000-000000000007",
        code: "Z9",
        category: "Pasif Türk Romanı",
        deweyRange: "813.01",
        isActive: false,
      },
      {
        id: "00000000-0000-4000-8000-000000000008",
        code: "H1",
        category: "Tarih",
        deweyRange: "900-999",
        isActive: true,
      },
    ];

    const rankedFor81301 = rankShelvesForDewey("813.01", shelves);
    expect(rankedFor81301.map((r) => r.shelf.code)).toEqual([
      "D1",
      "C3",
      "B1",
      "B2",
      "B10",
      "A1",
    ]);

    const rankedFor81350 = rankShelvesForDewey("813.5", shelves);
    expect(rankedFor81350.map((r) => r.shelf.code)).toEqual([
      "C3",
      "B1",
      "B2",
      "B10",
      "A1",
    ]);

    const rankedFor89173 = rankShelvesForDewey("891.73", shelves);
    expect(rankedFor89173.map((r) => r.shelf.code)).toEqual(["A1"]);

    expect(rankShelvesForDewey(null, shelves)).toEqual([]);
    expect(rankShelvesForDewey("813", [])).toEqual([]);
  });

  it("formats shelf suggestion labels cleanly with fallbacks", () => {
    expect(
      formatShelfSuggestionLabel({
        code: "B1",
        category: "Türk Edebiyatı",
        deweyRange: "810-819",
      }),
    ).toBe("B1 — Türk Edebiyatı (810-819)");
    expect(
      formatShelfSuggestionLabel({
        code: "B1",
        label: "Romanlar",
        category: null,
        deweyRange: "813",
      }),
    ).toBe("B1 — Romanlar (813)");
    expect(
      formatShelfSuggestionLabel({
        code: "B1",
        label: null,
        category: null,
        deweyRange: null,
      }),
    ).toBe("B1");
  });
});
