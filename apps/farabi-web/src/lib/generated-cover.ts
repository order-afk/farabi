/**
 * The design of covers for books without an image, after the covers that Project Gutenberg generates:
 * a white band with title and author above bold shapes in two colours. The colours are the same on
 * every surface of the app, so their contrast is fixed; generated-cover.test.ts checks it.
 */

export const COVER_PAPER = "#ffffff";
export const COVER_INK = { title: "#18181b", author: "#3f3f46" } as const;

export interface CoverPalette {
  /** Background of the art and of the school's name, which is written in COVER_PAPER. */
  readonly primary: string;
  readonly accent: string;
}

export const COVER_PALETTES: readonly CoverPalette[] = [
  { primary: "#1d3557", accent: "#f4a259" },
  { primary: "#0b525b", accent: "#f2cc8f" },
  { primary: "#7a1f3d", accent: "#f6bd60" },
  { primary: "#1f4d36", accent: "#e9c46a" },
  { primary: "#4a2545", accent: "#e5989b" },
  { primary: "#5c3a21", accent: "#e6c79c" },
  { primary: "#2d3a8c", accent: "#f9c74f" },
  { primary: "#9b2c1f", accent: "#f7d6a3" },
  { primary: "#334155", accent: "#7dd3c0" },
  { primary: "#12466b", accent: "#8ecae6" },
  { primary: "#4b5320", accent: "#dde5a1" },
  { primary: "#5b2a86", accent: "#c9b6f2" },
];

export const COVER_ART_WIDTH = 200;
export const COVER_ART_HEIGHT = 189;

/** One path of the art, filled, or drawn as a line if it has a width. */
export interface CoverPattern {
  readonly name: string;
  readonly path: string;
  readonly lineWidth?: number;
}

export const COVER_PATTERNS: readonly CoverPattern[] = [
  { name: "bars", path: "M18 0h34v189h-34zM68 0h12v189h-12zM96 0h50v189h-50zM162 0h10v189h-10z" },
  {
    name: "frames",
    path: "M20 189V20H200M58 189V58H200M96 189V96H200M134 189V134H200",
    lineWidth: 18,
  },
  {
    name: "stripes",
    path: "M-20 60L60 -20M-20 120L120 -20M-20 180L180 -20M10 210L220 0M70 210L220 60M130 210L220 120",
    lineWidth: 20,
  },
  {
    name: "rings",
    path: "M84 94a16 16 0 1 0 32 0a16 16 0 1 0 -32 0M54 94a46 46 0 1 0 92 0a46 46 0 1 0 -92 0M24 94a76 76 0 1 0 152 0a76 76 0 1 0 -152 0",
    lineWidth: 14,
  },
  {
    name: "arcs",
    path: "M0 149A40 40 0 0 1 40 189M0 109A80 80 0 0 1 80 189M0 69A120 120 0 0 1 120 189M0 29A160 160 0 0 1 160 189",
    lineWidth: 18,
  },
  {
    name: "triangles",
    path: "M0 63L50 0L100 63zM100 63L150 0L200 63zM0 126L50 63L100 126zM100 126L150 63L200 126zM0 189L50 126L100 189zM100 189L150 126L200 189z",
  },
  {
    name: "half-circles",
    path: "M0 56a50 50 0 0 1 100 0zM100 6a50 50 0 0 0 100 0zM0 69a50 50 0 0 0 100 0zM100 119a50 50 0 0 1 100 0zM0 182a50 50 0 0 1 100 0zM100 132a50 50 0 0 0 100 0z",
  },
  { name: "steps", path: "M0 189V20H46V62H92V104H138V146H184V189z" },
  {
    name: "chevrons",
    path: "M-10 70L100 0L210 70M-10 120L100 50L210 120M-10 170L100 100L210 170M-10 220L100 150L210 220",
    lineWidth: 20,
  },
  {
    name: "quarter-circles",
    path: "M0 0H90A90 90 0 0 1 0 90zM100 0H190A90 90 0 0 1 100 90zM100 189H10A90 90 0 0 1 100 99zM200 189H110A90 90 0 0 1 200 99z",
  },
  { name: "sun", path: "M36 58a44 44 0 1 0 88 0a44 44 0 1 0 -88 0M0 114h200v10h-200zM0 134h200v10h-200zM0 154h200v35h-200z" },
  {
    name: "diamonds",
    path: "M50 0L94 47L50 94L6 47zM150 0L194 47L150 94L106 47zM50 95L94 142L50 189L6 142zM150 95L194 142L150 189L106 142zM100 52L142 94L100 137L58 94z",
  },
];

export interface CoverSubject {
  /** Keeps the cover of a title the same on every page, and when its data is corrected. */
  readonly materialId?: string | null;
  readonly title: string;
  readonly author?: string | null;
}

export interface CoverDesign {
  readonly palette: CoverPalette;
  readonly pattern: CoverPattern;
  readonly mirrored: boolean;
}

/** FNV-1a, with the last step of MurmurHash3: similar ids must not get similar covers. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  }
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export function coverDesign({ materialId, title, author }: CoverSubject): CoverDesign {
  let rest = hash(materialId || `${title}\u0000${author ?? ""}`);
  const take = (count: number) => {
    const picked = rest % count;
    rest = Math.floor(rest / count);
    return picked;
  };
  return {
    palette: COVER_PALETTES[take(COVER_PALETTES.length)]!,
    pattern: COVER_PATTERNS[take(COVER_PATTERNS.length)]!,
    mirrored: take(2) === 1,
  };
}
