import { describe, expect, it } from "vitest";
import {
  isBookBarcode,
  isbn10ToIsbn13,
  isStudentBarcodePayload,
  isValidAssetCode,
  isValidEan13,
  normalizeTurkishQBarcode,
  parseBarcode,
  readCopyLabel,
  readInventoryScanLabel,
} from "./barcode";

describe("readCopyLabel", () => {
  it("reads asset numbers as a scanner sends them", () => {
    expect(readCopyLabel(" frb-000042\r")).toEqual({ ok: true, assetNumber: "FRB-000042" });
    expect(readCopyLabel("1453")).toEqual({ ok: true, assetNumber: "1453" });
  });

  it("explains an ISBN, and refuses cards without repeating their code", () => {
    for (const isbn of ["9789750719387", "9789750719380"]) {
      expect(readCopyLabel(isbn)).toMatchObject({
        ok: false,
        message: expect.stringContaining("ISBN"),
      });
    }
    for (const code of ["STD123456789012", "frb_card_synthetic_0001_alfa", "11111111111", ""]) {
      const result = readCopyLabel(code);
      expect(result.ok, code).toBe(false);
      if (code) expect(JSON.stringify(result)).not.toContain(code);
    }
  });
});

describe("isValidEan13", () => {
  it("accepts valid 978 and 979 EAN-13 codes", () => {
    expect(isValidEan13("9780306406157")).toBe(true);
    expect(isValidEan13("9789750719387")).toBe(true);
    expect(isValidEan13("9791032305690")).toBe(true);
  });

  it("rejects corrupted EAN-13 check digits and malformed lengths", () => {
    expect(isValidEan13("9780306406158")).toBe(false);
    expect(isValidEan13("9789750719380")).toBe(false);
    expect(isValidEan13("978030640615")).toBe(false);
    expect(isValidEan13("978-0306406157")).toBe(false);
    expect(isValidEan13("978030640615X")).toBe(false);
  });
});

describe("isbn10ToIsbn13", () => {
  it("converts valid ISBN-10 codes including uppercase and lowercase X check digits", () => {
    expect(isbn10ToIsbn13("0306406152")).toBe("9780306406157");
    expect(isbn10ToIsbn13("080442957X")).toBe("9780804429573");
    expect(isbn10ToIsbn13("0-8044-2957-x")).toBe("9780804429573");
  });

  it("returns null for invalid ISBN-10 checksums or malformed inputs", () => {
    expect(isbn10ToIsbn13("0306406153")).toBeNull();
    expect(isbn10ToIsbn13("0804429571")).toBeNull();
    expect(isbn10ToIsbn13("12345")).toBeNull();
    expect(isbn10ToIsbn13("ABCDEFGHIJ")).toBeNull();
  });
});

describe("parseBarcode", () => {
  it("classifies revocable frb_card_ student card tokens and preserves token case", () => {
    const token = "frb_card_9f8A7b6C5d4E3f2a_1B-2c";
    expect(parseBarcode(token)).toEqual({
      kind: "STUDENT_CARD",
      normalized: token,
      raw: token,
    });
  });

  it("rejects truncated or malformed frb_card_ tokens as UNKNOWN", () => {
    const shortCard = parseBarcode("frb_card_short123");
    expect(shortCard.kind).toBe("UNKNOWN");

    const upperPrefix = parseBarcode("FRB_CARD_9f8A7b6C5d4E3f2a1b2c");
    expect(upperPrefix.kind).toBe("UNKNOWN");
  });

  it("classifies valid 13-digit 978/979 ISBNs and strips hyphens", () => {
    expect(parseBarcode("978-975-07-1938-7")).toEqual({
      kind: "ISBN_13",
      normalized: "9789750719387",
      raw: "978-975-07-1938-7",
    });
  });

  it("rejects corrupted ISBN-13 with INVALID_ISBN13_CHECKSUM and non-book EAN-13 as UNKNOWN", () => {
    const badIsbn13 = parseBarcode("9780306406158");
    expect(badIsbn13).toEqual({
      kind: "UNKNOWN",
      normalized: "9780306406158",
      raw: "9780306406158",
      reason: "INVALID_ISBN13_CHECKSUM",
    });

    const badHyphenatedIsbn13 = parseBarcode("978-975-07-1938-0");
    expect(badHyphenatedIsbn13.kind).toBe("UNKNOWN");
    if (badHyphenatedIsbn13.kind === "UNKNOWN") {
      expect(badHyphenatedIsbn13.reason).toBe("INVALID_ISBN13_CHECKSUM");
    }

    const retailEan13 = parseBarcode("8690504012343");
    expect(retailEan13.kind).toBe("UNKNOWN");
  });

  it("converts valid ISBN-10 (including 12345-6789X) to ISBN_13 with convertedFromIsbn10 flag", () => {
    expect(parseBarcode("0-8044-2957-X")).toEqual({
      kind: "ISBN_13",
      normalized: "9780804429573",
      raw: "0-8044-2957-X",
      convertedFromIsbn10: true,
    });

    expect(parseBarcode("12345-6789X")).toEqual({
      kind: "ISBN_13",
      normalized: "9781234567897",
      raw: "12345-6789X",
      convertedFromIsbn10: true,
    });
  });

  it("rejects corrupted ISBN-10 codes (including X suffix) as UNKNOWN", () => {
    expect(parseBarcode("080442958X").kind).toBe("UNKNOWN");
    expect(parseBarcode("0306406159").kind).toBe("UNKNOWN");
  });

  it("classifies plain numeric, short, and alphanumeric school asset codes and normalizes to uppercase", () => {
    expect(parseBarcode("00404")).toEqual({
      kind: "ASSET_CODE",
      normalized: "00404",
      raw: "00404",
    });

    expect(parseBarcode("12345")).toEqual({
      kind: "ASSET_CODE",
      normalized: "12345",
      raw: "12345",
    });

    expect(parseBarcode("ab1")).toEqual({
      kind: "ASSET_CODE",
      normalized: "AB1",
      raw: "ab1",
    });

    expect(parseBarcode("7")).toEqual({
      kind: "ASSET_CODE",
      normalized: "7",
      raw: "7",
    });

    expect(parseBarcode("FRB-000142")).toEqual({
      kind: "ASSET_CODE",
      normalized: "FRB-000142",
      raw: "FRB-000142",
    });

    expect(parseBarcode("frt-taek234556")).toEqual({
      kind: "ASSET_CODE",
      normalized: "FRT-TAEK234556",
      raw: "frt-taek234556",
    });
  });

  it("strips surrounding whitespace and invisible USB HID control characters", () => {
    const raw = "\u0002\u200B  frb-000001 \r\n\u0003";
    expect(parseBarcode(raw)).toEqual({
      kind: "ASSET_CODE",
      normalized: "FRB-000001",
      raw,
    });
  });

  it("rejects empty strings, hyphen-only strings, and unrecognized garbage input as UNKNOWN", () => {
    expect(parseBarcode("   \r\n\u0000 ").kind).toBe("UNKNOWN");
    expect(parseBarcode("----").kind).toBe("UNKNOWN");
    expect(parseBarcode("-INVALID--CODE-").kind).toBe("UNKNOWN");
    expect(parseBarcode("http://example.com/?q=123").kind).toBe("UNKNOWN");
  });
});

describe("isValidAssetCode", () => {
  it("accepts real numeric, short, and alphanumeric asset codes", () => {
    expect(isValidAssetCode("00404")).toBe(true);
    expect(isValidAssetCode("12345")).toBe(true);
    expect(isValidAssetCode("AB1")).toBe(true);
    expect(isValidAssetCode("7")).toBe(true);
    expect(isValidAssetCode("frb-000142")).toBe(true);
    expect(isValidAssetCode("FRT-TAEK234556")).toBe(true);
  });

  it("rejects ISBNs, corrupted ISBN-13s, student cards, and malformed strings", () => {
    expect(isValidAssetCode("12345-6789X")).toBe(false);
    expect(isValidAssetCode("9780306406157")).toBe(false);
    expect(isValidAssetCode("9780306406158")).toBe(false);
    expect(isValidAssetCode("frb_card_9f8A7b6C5d4E3f2a_1B-2c")).toBe(false);
    expect(isValidAssetCode("----")).toBe(false);
    expect(isValidAssetCode("-INVALID--CODE-")).toBe(false);
  });
});

describe("isBookBarcode", () => {
  it.each([
    "FRB-000001",
    "frb-2026-000142",
    "9789750719387",
    "978-975-07-1938-7",
    "9789750719380", // damaged ISBN check digit
    "4006381333931", // other EAN-13 products
    "0306406152",
    "080442957X",
  ])("recognises %s", (code) => {
    expect(isBookBarcode(code)).toBe(true);
  });

  it.each(["1", "142", "1002", "SYN-1002", "2026-142", "12/A", "0306406153"])(
    "leaves %s usable as a school number",
    (code) => {
      expect(isBookBarcode(code)).toBe(false);
    },
  );
});

describe("STD student card barcode helpers", () => {
  it("recognizes valid uppercase alphanumeric STD payloads and rejects invalid ones", () => {
    expect(isStudentBarcodePayload("STD1001")).toBe(true);
    expect(isStudentBarcodePayload(" std2026101 \r\n")).toBe(true);
    expect(isStudentBarcodePayload("STDSYN0901")).toBe(true);
    expect(isStudentBarcodePayload("STD")).toBe(false);
    expect(isStudentBarcodePayload("STD-1001")).toBe(false);
    expect(isStudentBarcodePayload("FRB-000001")).toBe(false);
    expect(isStudentBarcodePayload("frb_card_1234567890123456")).toBe(false);
  });
});

describe("normalizeTurkishQBarcode", () => {
  it("maps Turkish-Q asterisk separators to hyphens and Turkish I variants to ASCII I", () => {
    expect(normalizeTurkishQBarcode(" frb*2026*000142\r\n")).toBe(
      "frb-2026-000142",
    );
    expect(normalizeTurkishQBarcode("kİtap*ı1")).toBe("kItap-I1");
  });

  it("leaves frb_card_ tokens intact", () => {
    const token = "frb_card_9f8A7b6C5d4E3f2a_1B-2c";
    expect(normalizeTurkishQBarcode(token)).toBe(token);
  });
});

describe("readInventoryScanLabel", () => {
  it("accepts normal and Turkish-Q normalized asset codes", () => {
    expect(readInventoryScanLabel("FRB*2026*000142")).toEqual({
      ok: true,
      assetNumber: "FRB-2026-000142",
    });
    expect(readInventoryScanLabel("  1453\r ")).toEqual({
      ok: true,
      assetNumber: "1453",
    });
    expect(readInventoryScanLabel("KİTAP*1")).toEqual({
      ok: true,
      assetNumber: "KITAP-1",
    });
  });

  it("rejects ISBNs, student cards, and 11-digit numbers without echoing sensitive values", () => {
    const isbn = readInventoryScanLabel("9789750719387");
    expect(isbn.ok).toBe(false);
    if (!isbn.ok) {
      expect(isbn.kind).toBe("isbn");
      expect(isbn.message).toContain("ISBN");
    }

    for (const sensitive of [
      "STD123456789012",
      "frb_card_synthetic_0001_alfa",
      "12345678901",
    ]) {
      const res = readInventoryScanLabel(sensitive);
      expect(res.ok, sensitive).toBe(false);
      if (!res.ok) {
        expect(res.kind).toBe("sensitive");
        expect(JSON.stringify(res)).not.toContain(sensitive);
      }
    }
  });

  it("rejects empty and malformed barcodes as invalid", () => {
    expect(readInventoryScanLabel("   \r\n")).toMatchObject({
      ok: false,
      kind: "invalid",
    });
    expect(readInventoryScanLabel("----")).toMatchObject({
      ok: false,
      kind: "invalid",
    });
  });
});

