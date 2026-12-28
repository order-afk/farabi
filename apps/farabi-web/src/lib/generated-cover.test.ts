import { describe, expect, it } from "vitest";
import {
  COVER_INK,
  COVER_PAPER,
  COVER_PALETTES,
  COVER_PATTERNS,
  coverDesign,
} from "./generated-cover";

/** WCAG 2 contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light! + 0.05) / (dark! + 0.05);
}

const uuid = (n: number) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;

describe("generated covers", () => {
  it("have a readable school name, title and author in every palette (WCAG AA)", () => {
    expect(COVER_PALETTES.length).toBeGreaterThanOrEqual(10);
    expect(COVER_PALETTES.length).toBeLessThanOrEqual(12);
    for (const { primary, accent } of COVER_PALETTES) {
      expect(contrast(COVER_PAPER, primary), primary).toBeGreaterThanOrEqual(4.5);
      // For graphics, WCAG asks for 3:1.
      expect(contrast(accent, primary), `${accent} on ${primary}`).toBeGreaterThanOrEqual(3);
    }
    for (const ink of Object.values(COVER_INK)) {
      expect(contrast(ink, COVER_PAPER), ink).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("look the same each time, whichever page shows the book", () => {
    const book = { materialId: uuid(1), title: "Nutuk", author: "Mustafa Kemal Atatürk" };
    expect(coverDesign(book)).toEqual(coverDesign({ ...book }));
    // The id decides, so a corrected title keeps its cover.
    expect(coverDesign({ ...book, title: "Söylev" })).toEqual(coverDesign(book));
    const { title, author } = book;
    expect(coverDesign({ title, author })).toEqual(coverDesign({ title, author, materialId: null }));
  });

  it("use every palette and pattern about equally, also for ids that differ only at the end", () => {
    const palettes = new Map<unknown, number>();
    const patterns = new Map<unknown, number>();
    const count = 2400;
    for (let i = 0; i < count; i += 1) {
      const { palette, pattern } = coverDesign({ materialId: uuid(i), title: "Aynı", author: null });
      palettes.set(palette, (palettes.get(palette) ?? 0) + 1);
      patterns.set(pattern, (patterns.get(pattern) ?? 0) + 1);
    }
    expect(palettes.size).toBe(COVER_PALETTES.length);
    expect(patterns.size).toBe(COVER_PATTERNS.length);
    for (const uses of [palettes, patterns]) {
      const fair = count / uses.size;
      expect(Math.min(...uses.values())).toBeGreaterThan(fair * 0.6);
      expect(Math.max(...uses.values())).toBeLessThan(fair * 1.4);
    }
  });
});
