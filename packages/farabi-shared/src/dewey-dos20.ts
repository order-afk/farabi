/**
 * Turkish DOS 20 (Millî Kütüphane Türkçe Dewey Onlu Sınıflama) presets and pure helpers
 * for shelf subject categorization, Dewey range validation/normalization, and shelf suggestion ranking.
 *
 * All operations are strictly O(n) with zero backtracking regexes and integer scaled arithmetic
 * (6 decimal digits precision) to avoid floating-point rounding drift.
 */

export const SHELF_CATEGORY_MAX_LENGTH = 80;
export const SHELF_DEWEY_RANGE_MAX_LENGTH = 120;

export interface Dos20ShelfPreset {
  readonly id: string;
  readonly deweyRange: string;
  readonly category: string;
}

/**
 * Official Turkish DOS 20 shelf presets (Millî Kütüphane Türkçe Dewey):
 * - 810-819 = Türk Edebiyatı
 * - 820-899 = Dünya Edebiyatı
 */
export const DOS20_SHELF_PRESETS: readonly Dos20ShelfPreset[] = [
  { id: "dos20-000", deweyRange: "000-099", category: "Başvuru & Genel" },
  { id: "dos20-100", deweyRange: "100-199", category: "Felsefe & Psikoloji" },
  { id: "dos20-200", deweyRange: "200-299", category: "Din" },
  { id: "dos20-300", deweyRange: "300-399", category: "Sosyal Bilimler" },
  { id: "dos20-400", deweyRange: "400-499", category: "Dil & Sözlükler" },
  { id: "dos20-500", deweyRange: "500-599", category: "Temel Bilimler" },
  {
    id: "dos20-600",
    deweyRange: "600-699",
    category: "Teknoloji & Uygulamalı Bilimler",
  },
  { id: "dos20-700", deweyRange: "700-799", category: "Sanat & Spor" },
  { id: "dos20-810", deweyRange: "810-819", category: "Türk Edebiyatı" },
  { id: "dos20-820", deweyRange: "820-899", category: "Dünya Edebiyatı" },
  {
    id: "dos20-900",
    deweyRange: "900-999",
    category: "Tarih, Coğrafya & Biyografi",
  },
] as const;

const DEWEY_MAX_DECIMALS = 6;
const DEWEY_SCALE = 1_000_000;
const DEWEY_RULE_TOKEN_RE = /^(\d{3})(?:\.(\d{1,6}))?$/;
const DEWEY_MATERIAL_CODE_RE = /^(\d{3})(?:\.(\d+))?(?=$|[\s/-])/;

export interface DeweyRangeSegment {
  readonly raw: string;
  readonly startCode: string;
  readonly endCode: string;
  /** Inclusive scaled integer lower bound (value * 1_000_000). */
  readonly low: number;
  /** Exclusive scaled integer upper bound (value * 1_000_000). */
  readonly high: number;
  /** Width of the matched interval (`high - low`); smaller means more specific. */
  readonly width: number;
}

export type ParseDeweyRangeResult =
  | {
      readonly ok: true;
      readonly normalized: string;
      readonly segments: readonly DeweyRangeSegment[];
    }
  | {
      readonly ok: false;
      readonly message: string;
    };

function tokenToBounds(
  intStr: string,
  fracStr: string | undefined,
): { low: number; high: number } {
  const intVal = Number(intStr);
  if (!fracStr || fracStr.length === 0) {
    const low = intVal * DEWEY_SCALE;
    return { low, high: low + DEWEY_SCALE };
  }
  const clipped = fracStr.slice(0, DEWEY_MAX_DECIMALS);
  const scaleStep = 10 ** (DEWEY_MAX_DECIMALS - clipped.length);
  const fracVal = Number(clipped) * scaleStep;
  const low = intVal * DEWEY_SCALE + fracVal;
  return { low, high: low + scaleStep };
}

/**
 * Extracts and normalizes the leading numeric Dewey code from a material's `dewey_code`
 * (e.g. `" 813.01 "` -> `"813.01"`, `"813 PAM"` -> `"813"`, `"invalid"` -> `null`).
 */
export function normalizeDeweyCode(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const match = DEWEY_MATERIAL_CODE_RE.exec(trimmed);
  if (!match) return null;
  const intPart = match[1]!;
  const fracPart = match[2];
  return fracPart ? `${intPart}.${fracPart}` : intPart;
}

function deweyCodeToScaledValue(normalizedCode: string): number {
  const dotIdx = normalizedCode.indexOf(".");
  if (dotIdx === -1) {
    return Number(normalizedCode) * DEWEY_SCALE;
  }
  const intVal = Number(normalizedCode.slice(0, dotIdx));
  const fracStr = normalizedCode
    .slice(dotIdx + 1, dotIdx + 1 + DEWEY_MAX_DECIMALS)
    .padEnd(DEWEY_MAX_DECIMALS, "0");
  return intVal * DEWEY_SCALE + Number(fracStr);
}

/**
 * Validates and normalizes a shelf `dewey_range` rule.
 * Accepts:
 * - Single code/prefix: `"813"`, `"894.35"`
 * - Inclusive range: `"810-819"`, `"500-699"`, `"813.01-813.99"`
 * - Comma-separated list of codes/ranges: `"810-819, 894.35"`
 */
export function validateAndNormalizeDeweyRange(
  raw: string,
): ParseDeweyRangeResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      message: "Dewey aralığı boş olamaz.",
    };
  }
  if (trimmed.length > SHELF_DEWEY_RANGE_MAX_LENGTH) {
    return {
      ok: false,
      message: `Dewey aralığı en fazla ${SHELF_DEWEY_RANGE_MAX_LENGTH} karakter olabilir.`,
    };
  }

  const parts = trimmed.split(",");
  const segments: DeweyRangeSegment[] = [];
  const seen = new Set<string>();

  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (part.length === 0) {
      return {
        ok: false,
        message:
          "Dewey aralığında boş veya fazla virgül bulunuyor (ör. 810-819 veya 810-819, 894.35).",
      };
    }

    const hyphenParts = part.split("-");
    if (hyphenParts.length > 2) {
      return {
        ok: false,
        message: `Geçersiz Dewey aralığı: "${part}". Aralık için tek tire kullanın (ör. 810-819).`,
      };
    }

    if (hyphenParts.length === 1) {
      const token = hyphenParts[0]!.trim();
      const match = DEWEY_RULE_TOKEN_RE.exec(token);
      if (!match) {
        return {
          ok: false,
          message: `Geçersiz Dewey kodu: "${part}". 3 basamaklı kod girin (ör. 813, 810-819, 894.35).`,
        };
      }
      const bounds = tokenToBounds(match[1]!, match[2]);
      if (!seen.has(token)) {
        seen.add(token);
        segments.push({
          raw: token,
          startCode: token,
          endCode: token,
          low: bounds.low,
          high: bounds.high,
          width: bounds.high - bounds.low,
        });
      }
      continue;
    }

    const startToken = hyphenParts[0]!.trim();
    const endToken = hyphenParts[1]!.trim();
    const startMatch = DEWEY_RULE_TOKEN_RE.exec(startToken);
    const endMatch = DEWEY_RULE_TOKEN_RE.exec(endToken);

    if (!startMatch || !endMatch) {
      return {
        ok: false,
        message: `Geçersiz Dewey aralığı: "${part}". Başlangıç ve bitiş 3 basamaklı kod olmalıdır (ör. 810-819).`,
      };
    }

    const startBounds = tokenToBounds(startMatch[1]!, startMatch[2]);
    const endBounds = tokenToBounds(endMatch[1]!, endMatch[2]);

    if (startBounds.low > endBounds.low) {
      return {
        ok: false,
        message: `Geçersiz Dewey aralığı: "${part}". Başlangıç kodu bitiş kodundan büyük olamaz.`,
      };
    }

    const canonical =
      startToken === endToken ? startToken : `${startToken}-${endToken}`;
    const high = Math.max(startBounds.high, endBounds.high);

    if (!seen.has(canonical)) {
      seen.add(canonical);
      segments.push({
        raw: canonical,
        startCode: startToken,
        endCode: endToken,
        low: startBounds.low,
        high,
        width: high - startBounds.low,
      });
    }
  }

  const normalized = segments.map((s) => s.raw).join(", ");
  if (normalized.length > SHELF_DEWEY_RANGE_MAX_LENGTH) {
    return {
      ok: false,
      message: `Dewey aralığı en fazla ${SHELF_DEWEY_RANGE_MAX_LENGTH} karakter olabilir.`,
    };
  }

  return { ok: true, normalized, segments };
}

/**
 * Checks whether a material's `dewey_code` matches a shelf's `dewey_range` rule.
 * Returns the most specific matching segment (smallest width), or `null` if no match.
 */
export function matchDeweyCodeToRange(
  deweyCode: string | null | undefined,
  deweyRange: string | null | undefined,
): DeweyRangeSegment | null {
  const normalizedCode = normalizeDeweyCode(deweyCode);
  if (!normalizedCode || !deweyRange) return null;

  const parsed = validateAndNormalizeDeweyRange(deweyRange);
  if (!parsed.ok) return null;

  const value = deweyCodeToScaledValue(normalizedCode);
  let best: DeweyRangeSegment | null = null;

  for (const segment of parsed.segments) {
    if (value >= segment.low && value < segment.high) {
      if (best === null || segment.width < best.width) {
        best = segment;
      }
    }
  }

  return best;
}

/**
 * Infers the Turkish DOS 20 shelf preset from a material's `dewey_code`
 * (e.g. `"813.01"` -> `{ category: "Türk Edebiyatı", deweyRange: "810-819" }`).
 */
export function inferDos20Preset(
  deweyCode: string | null | undefined,
): Dos20ShelfPreset | null {
  const normalizedCode = normalizeDeweyCode(deweyCode);
  if (!normalizedCode) return null;

  for (const preset of DOS20_SHELF_PRESETS) {
    if (matchDeweyCodeToRange(normalizedCode, preset.deweyRange)) {
      return preset;
    }
  }
  return null;
}

/**
 * Convenience helper returning the inferred Turkish DOS 20 category name
 * (e.g. `"813.01"` -> `"Türk Edebiyatı"`, `"891.73"` -> `"Dünya Edebiyatı"`).
 */
export function inferDos20Category(
  deweyCode: string | null | undefined,
): string | null {
  return inferDos20Preset(deweyCode)?.category ?? null;
}

export interface ShelfDeweyCandidate {
  readonly id: string;
  readonly code: string;
  readonly label?: string | null;
  readonly category?: string | null;
  readonly deweyRange?: string | null;
  readonly isActive: boolean;
}

export interface RankedShelfSuggestion<T extends ShelfDeweyCandidate> {
  readonly shelf: T;
  readonly matchedSegment: DeweyRangeSegment;
  /** Smaller width = more specific rule match. */
  readonly specificityWidth: number;
}

function compareShelfCodeDeterministic(a: string, b: string): number {
  return (
    a.localeCompare(b, "en", { numeric: true, sensitivity: "base" }) ||
    (a < b ? -1 : a > b ? 1 : 0)
  );
}

/**
 * Ranks active shelves matching a material's `dewey_code`.
 * - Excludes inactive shelves (`isActive !== true`).
 * - Most specific matching range/prefix comes first (e.g. `813.01` < `813` < `810-819` < `800-899`).
 * - Deterministic tie-break by shelf code, then shelf ID.
 */
export function rankShelvesForDewey<T extends ShelfDeweyCandidate>(
  deweyCode: string | null | undefined,
  shelves: readonly T[],
): RankedShelfSuggestion<T>[] {
  const normalizedCode = normalizeDeweyCode(deweyCode);
  if (!normalizedCode || shelves.length === 0) return [];

  const matches: RankedShelfSuggestion<T>[] = [];
  for (const shelf of shelves) {
    if (!shelf.isActive || !shelf.deweyRange) continue;
    const matchedSegment = matchDeweyCodeToRange(
      normalizedCode,
      shelf.deweyRange,
    );
    if (matchedSegment) {
      matches.push({
        shelf,
        matchedSegment,
        specificityWidth: matchedSegment.width,
      });
    }
  }

  matches.sort(
    (a, b) =>
      a.specificityWidth - b.specificityWidth ||
      compareShelfCodeDeterministic(a.shelf.code, b.shelf.code) ||
      a.shelf.id.localeCompare(b.shelf.id),
  );

  return matches;
}

/**
 * Formats a shelf suggestion summary for UI hints, e.g.
 * `"B1 — Türk Edebiyatı (810-819)"`.
 */
export function formatShelfSuggestionLabel(shelf: {
  readonly code: string;
  readonly category?: string | null;
  readonly label?: string | null;
  readonly deweyRange?: string | null;
}): string {
  const descriptor = shelf.category?.trim() || shelf.label?.trim() || null;
  const range = shelf.deweyRange?.trim() || null;
  let text = shelf.code;
  if (descriptor) {
    text += ` — ${descriptor}`;
  }
  if (range) {
    text += ` (${range})`;
  }
  return text;
}
