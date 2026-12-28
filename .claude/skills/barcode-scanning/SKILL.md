---
name: barcode-scanning
description: Three-tier barcode contract (ISBN, Asset Code, Student Card), unified parser in packages/farabi-shared, and Web USB HID keyboard hook rules.
---

# Barcode Scanning & Input Contract

This skill governs all barcode/QR parsing and scanner hardware integrations in `apps/farabi-web` and `packages/farabi-shared`.

## 1. Three-Tier Barcode Contract
1. **ISBN (Bibliographic):** `EAN-13` (13 digits, `978`/`979` prefix) or `ISBN-10` (10 characters). Always normalize valid `ISBN-10` inputs to `ISBN-13` with recalculated check digit.
2. **Asset Code (Physical Copy):** `Code 128` alphanumeric `asset_number` (e.g., `FRB-2026-000142` or school-defined alphanumeric code). Matches `copies.asset_number`.
3. **Student Card (Member Identity):** `Code 128` with a random barcode, `STD` and twelve digits (e.g., `STD482915073364`), new with every printed card (`students.card_barcode`). Cards from before v2.4.0 carry a random token prefixed with `frb_card_`. Never derive a card's barcode from the school number, and never encode T.C. Kimlik No or raw personal data.

## 2. Unified Parser (`packages/farabi-shared/src/barcode.ts`)
- Implement a single pure, zero-dependency TypeScript parser in `packages/farabi-shared/src/barcode.ts` used by both Web and API.
- Input: raw scanned string (trim whitespace, strip control characters).
- Output: discriminated union:
  - `{ type: "student_card"; token: string }`
  - `{ type: "isbn"; isbn13: string; raw: string }`
  - `{ type: "asset_code"; assetNumber: string }`
  - `{ type: "unknown"; raw: string; reason: string }`
- Reject corrupted `EAN-13` / `ISBN-10` check digits cleanly as `unknown` (never silently accept invalid ISBN checksums).

## 3. Web USB HID Keyboard Hook (`apps/farabi-web`)
Physical USB barcode scanners emulate rapid keyboard input followed by `Enter`:
- **Timing threshold:** Detect scanner bursts where inter-keystroke delay is `< 50 ms` and terminated by `Enter` (or `Tab`).
- **Focus-resilient:** Capture bursts globally on circulation/inventory views even if a specific `<input>` is not focused, **without** hijacking or corrupting normal human typing inside `<input>`, `<textarea>`, or `<select>` elements.
- Clear/ignore stray modifier keys and prevent default form submission when routing a scanner burst directly to the circulation handler.
