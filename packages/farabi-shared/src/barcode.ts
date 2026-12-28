import { STUDENT_CARD_PREFIX } from "./constants";

export type ParsedBarcode =
  | {
      kind: "STUDENT_CARD";
      normalized: string;
      raw: string;
    }
  | {
      kind: "ISBN_13";
      normalized: string;
      raw: string;
      convertedFromIsbn10?: true;
    }
  | {
      kind: "ASSET_CODE";
      normalized: string;
      raw: string;
    }
  | {
      kind: "UNKNOWN";
      normalized: string;
      raw: string;
      reason: string;
    };

const INVISIBLE_AND_WHITESPACE_RE =
  // eslint-disable-next-line no-control-regex -- Intentionally strips ASCII control characters from USB HID scanner input
  /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060\uFEFF\s]+/g;

export function computeEan13CheckDigit(twelveDigits: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const digit = twelveDigits.charCodeAt(i) - 48;
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  return (10 - (sum % 10)) % 10;
}

/**
 * Validates a strict 13-digit EAN-13 code and its modulo-10 checksum.
 */
export function isValidEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) {
    return false;
  }
  const expected = computeEan13CheckDigit(code.slice(0, 12));
  const actual = code.charCodeAt(12) - 48;
  return expected === actual;
}

/** The last character of an ISBN-10, computed from the nine digits before it. */
export function computeIsbn10CheckDigit(nineDigits: string): string {
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    sum += (nineDigits.charCodeAt(i) - 48) * (10 - i);
  }
  const check = (11 - (sum % 11)) % 11;
  return check === 10 ? "X" : String(check);
}

/**
 * Validates an ISBN-10 string (supporting 'X'/'x' check digit and optional hyphens/spaces)
 * and converts it to a normalized 13-digit 978-prefixed ISBN-13, or returns null if invalid.
 */
export function isbn10ToIsbn13(isbn10: string): string | null {
  const compact = isbn10.replace(/[\s-]+/g, "").toUpperCase();
  if (!/^\d{9}[\dX]$/.test(compact)) {
    return null;
  }

  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    const digit = compact.charCodeAt(i) - 48;
    sum += digit * (10 - i);
  }
  const lastChar = compact.charAt(9);
  const checkValue = lastChar === "X" ? 10 : lastChar.charCodeAt(0) - 48;
  sum += checkValue;

  if (sum % 11 !== 0) {
    return null;
  }

  const twelveDigits = `978${compact.slice(0, 9)}`;
  const checkDigit = computeEan13CheckDigit(twelveDigits);
  return `${twelveDigits}${checkDigit}`;
}

/**
 * Classifies a raw barcode or QR payload strictly into one of FARABİ's three barcode tiers
 * (Student Card token, ISBN-13, or Alphanumeric Asset Code) or rejects it as UNKNOWN.
 */
export function parseBarcode(rawInput: string): ParsedBarcode {
  const cleaned = rawInput.replace(INVISIBLE_AND_WHITESPACE_RE, "");

  if (cleaned.length === 0) {
    return {
      kind: "UNKNOWN",
      normalized: "",
      raw: rawInput,
      reason: "Barkod içeriği boş.",
    };
  }

  // 1. Revocable student card token: frb_card_ + min 16 alphanumeric/underscore/hyphen chars
  if (cleaned.startsWith(STUDENT_CARD_PREFIX)) {
    const tokenBody = cleaned.slice(STUDENT_CARD_PREFIX.length);
    if (/^[A-Za-z0-9_-]{16,128}$/.test(tokenBody)) {
      return {
        kind: "STUDENT_CARD",
        normalized: cleaned,
        raw: rawInput,
      };
    }
    return {
      kind: "UNKNOWN",
      normalized: cleaned,
      raw: rawInput,
      reason: "Geçersiz öğrenci kartı kodu formatı.",
    };
  }

  if (/^frb_card_/i.test(cleaned)) {
    return {
      kind: "UNKNOWN",
      normalized: cleaned,
      raw: rawInput,
      reason: "Geçersiz öğrenci kartı kodu öneki.",
    };
  }

  // Strip hyphens for bibliographic ISBN-13 and ISBN-10 evaluation
  const dehyphenated = cleaned.replace(/-/g, "");

  // 2. 13-digit 978/979 EAN-13 ISBN
  if (/^(?:978|979)\d{10}$/.test(dehyphenated)) {
    if (isValidEan13(dehyphenated)) {
      return {
        kind: "ISBN_13",
        normalized: dehyphenated,
        raw: rawInput,
      };
    }
    return {
      kind: "UNKNOWN",
      normalized: dehyphenated,
      raw: rawInput,
      reason: "INVALID_ISBN13_CHECKSUM",
    };
  }

  // Reject non-book 13-digit EAN-13 retail/ISSN codes before asset-code fallback
  if (/^\d{13}$/.test(dehyphenated)) {
    return {
      kind: "UNKNOWN",
      normalized: dehyphenated,
      raw: rawInput,
      reason: "Kitap dışı EAN-13 barkodu (978 veya 979 ile başlamalıdır).",
    };
  }

  // 3. 10-character ISBN-10 -> normalized to ISBN-13
  if (/^\d{9}[\dXx]$/.test(dehyphenated)) {
    const converted = isbn10ToIsbn13(dehyphenated);
    if (converted !== null) {
      return {
        kind: "ISBN_13",
        normalized: converted,
        raw: rawInput,
        convertedFromIsbn10: true,
      };
    }
    return {
      kind: "UNKNOWN",
      normalized: dehyphenated.toUpperCase(),
      raw: rawInput,
      reason: "Geçersiz ISBN-10 kontrol basamağı.",
    };
  }

  // 4. Plain numeric or alphanumeric school asset code (length 1-32, [A-Z0-9-], at least one [A-Z0-9])
  const upperAsset = cleaned.toUpperCase();
  if (
    upperAsset.length >= 1 &&
    upperAsset.length <= 32 &&
    /^[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?$/.test(upperAsset) &&
    !/--/.test(upperAsset)
  ) {
    return {
      kind: "ASSET_CODE",
      normalized: upperAsset,
      raw: rawInput,
    };
  }

  // 5. Unrecognized input
  return {
    kind: "UNKNOWN",
    normalized: cleaned,
    raw: rawInput,
    reason: "Tanımlanamayan barkod formatı.",
  };
}

/**
 * True for codes that can only come from a book: ISBNs (even with a damaged EAN-13 check digit),
 * other 13-digit product barcodes and FRB- asset codes. A school's own asset codes look like
 * school numbers, so they are not recognised here.
 */
export function isBookBarcode(rawInput: string): boolean {
  const parsed = parseBarcode(rawInput);
  return (
    parsed.kind === "ISBN_13" ||
    /^\d{13}$/.test(parsed.normalized) ||
    /^FRB-/i.test(parsed.normalized)
  );
}

/**
 * Returns true if and only if the input is classified as a valid ASSET_CODE by parseBarcode.
 */
export function isValidAssetCode(value: string): boolean {
  return parseBarcode(value).kind === "ASSET_CODE";
}

/**
 * Reads the number on a book's label. Any other code is refused with a message for the librarian,
 * which never repeats the code: it may come from a student card or an identity card.
 */
export function readCopyLabel(
  rawInput: string,
): { ok: true; assetNumber: string } | { ok: false; message: string } {
  const parsed = parseBarcode(rawInput);
  if (parsed.kind === "ISBN_13" || /^\d{13}$/.test(parsed.normalized)) {
    return {
      ok: false,
      message:
        "Bu, kitabın arkasındaki ISBN barkodu. Kütüphane etiketindeki barkodu okutun.",
    };
  }
  if (
    parsed.kind !== "ASSET_CODE" ||
    isStudentBarcodePayload(parsed.normalized) ||
    /^\d{11}$/.test(parsed.normalized)
  ) {
    return {
      ok: false,
      message:
        "Bu bir kitap etiketi değil. Kütüphane etiketindeki barkodu okutun.",
    };
  }
  return { ok: true, assetNumber: parsed.normalized };
}

const STUDENT_BARCODE_RE = /^STD[A-Z0-9]{1,29}$/;

/**
 * Returns true if the scanned value matches the Turkish-Q USB scanner safe
 * uppercase ASCII alphanumeric student card barcode format (`STD...`).
 */
export function isStudentBarcodePayload(rawInput: string): boolean {
  const cleaned = rawInput.replace(INVISIBLE_AND_WHITESPACE_RE, "").toUpperCase();
  return STUDENT_BARCODE_RE.test(cleaned);
}

/**
 * Normalizes a student card barcode input to its trimmed uppercase ASCII form.
 */
export function normalizeStudentBarcodeInput(rawInput: string): string {
  return rawInput.replace(INVISIBLE_AND_WHITESPACE_RE, "").toUpperCase();
}

/**
 * Strips invisible/control/whitespace characters and normalizes common Turkish-Q
 * USB HID scanner artifacts (e.g. `*` emitted instead of `-` between alphanumerics,
 * Turkish `İ`/`ı` mapped to ASCII `I`). Leaves `frb_card_` tokens untouched.
 */
export function normalizeTurkishQBarcode(rawInput: string): string {
  const cleaned = rawInput.replace(INVISIBLE_AND_WHITESPACE_RE, "");
  if (cleaned.length === 0 || /^frb_card_/i.test(cleaned)) {
    return cleaned;
  }
  return cleaned
    .replace(/[İı]/g, "I")
    .replace(/(?<=[A-Za-z0-9])\*(?=[A-Za-z0-9])/g, "-");
}

export type InventoryScanLabelResult =
  | { ok: true; assetNumber: string }
  | { ok: false; kind: "isbn" | "sensitive" | "invalid"; message: string };

/**
 * Reads a physical copy barcode label during an inventory count session.
 * Applies Turkish-Q normalization, rejects ISBNs, and refuses student cards or
 * 11-digit potential T.C. Kimlik numbers without echoing the scanned value.
 */
export function readInventoryScanLabel(
  rawInput: string,
): InventoryScanLabelResult {
  const normalized = normalizeTurkishQBarcode(rawInput);
  if (normalized.length === 0) {
    return {
      ok: false,
      kind: "invalid",
      message: "Barkod içeriği boş. Lütfen demirbaş etiketini tekrar okutun.",
    };
  }

  const parsed = parseBarcode(normalized);
  if (parsed.kind === "ISBN_13" || /^\d{13}$/.test(parsed.normalized)) {
    return {
      ok: false,
      kind: "isbn",
      message:
        "Bu, kitabın arkasındaki ISBN barkodu. Sayım için kütüphane etiketindeki demirbaş barkodunu okutun.",
    };
  }

  if (
    parsed.kind === "STUDENT_CARD" ||
    isStudentBarcodePayload(parsed.normalized) ||
    /^\d{11}$/.test(parsed.normalized)
  ) {
    return {
      ok: false,
      kind: "sensitive",
      message:
        "Bu bir kitap etiketi değil. Kütüphane etiketindeki demirbaş barkodunu okutun.",
    };
  }

  if (parsed.kind !== "ASSET_CODE") {
    return {
      ok: false,
      kind: "invalid",
      message:
        "Geçersiz barkod formatı. Sayım için kütüphane etiketindeki demirbaş barkodunu okutun.",
    };
  }

  return { ok: true, assetNumber: parsed.normalized };
}
