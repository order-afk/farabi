import crypto from "node:crypto";
import argon2 from "argon2";
import { jwtVerify, SignJWT } from "jose";
import {
  STUDENT_BARCODE_PREFIX,
  USER_ROLES,
  type UserRole,
} from "@farabi/shared";

export const ACCESS_TOKEN_TTL = "15m";
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;
/** How long a just-rotated refresh token may be retried, for a browser that lost the first answer. */
export const REFRESH_RETRY_WINDOW_MS = 15_000;

const JWT_ISSUER = "farabi-api";
const JWT_AUDIENCE = "farabi-client";

/**
 * OWASP-aligned Argon2id parameters suitable for on-premise school servers.
 */
export const ARGON2_HASH_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  raw: false,
} as const;

let dummyPasswordHashPromise: Promise<string> | null = null;

function getDummyPasswordHash(): Promise<string> {
  if (dummyPasswordHashPromise === null) {
    dummyPasswordHashPromise = argon2.hash(
      "farabi-timing-defense-dummy-secret-2026!",
      ARGON2_HASH_OPTIONS,
    );
  }
  return dummyPasswordHashPromise;
}

export async function hashPassword(plainPassword: string): Promise<string> {
  return argon2.hash(plainPassword, ARGON2_HASH_OPTIONS);
}

/**
 * Verifies a password against an Argon2id hash, always running a full Argon2id computation
 * even when the user record does not exist to prevent timing-based username enumeration.
 */
export async function verifyPasswordTimingSafe(
  storedHash: string | null | undefined,
  plainPassword: string,
): Promise<boolean> {
  const hashToVerify =
    storedHash && storedHash.startsWith("$argon2id$")
      ? storedHash
      : await getDummyPasswordHash();

  try {
    const matched = await argon2.verify(hashToVerify, plainPassword);
    return Boolean(storedHash && hashToVerify === storedHash && matched);
  } catch {
    // If a legacy placeholder or malformed hash caused verify() to reject, perform dummy hash check.
    const fallbackDummy = await getDummyPasswordHash();
    await argon2.verify(fallbackDummy, plainPassword).catch(() => false);
    return false;
  }
}

export interface AccessTokenClaims {
  readonly userId: string;
  readonly schoolId: string;
  readonly role: UserRole;
  readonly cardCodeIssuedAt?: string;
}

export async function signAccessToken(
  claims: AccessTokenClaims,
  accessSecret: string,
): Promise<string> {
  const key = new TextEncoder().encode(accessSecret);
  return new SignJWT({
    schoolId: claims.schoolId,
    role: claims.role,
    ...(claims.cardCodeIssuedAt !== undefined
      ? { cardCodeIssuedAt: claims.cardCodeIssuedAt }
      : {}),
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(claims.userId)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(ACCESS_TOKEN_TTL)
    .sign(key);
}

function isUserRole(value: unknown): value is UserRole {
  return (
    typeof value === "string" &&
    (USER_ROLES as readonly string[]).includes(value)
  );
}

export async function verifyAccessToken(
  token: string,
  accessSecret: string,
): Promise<AccessTokenClaims | null> {
  try {
    const key = new TextEncoder().encode(accessSecret);
    const { payload } = await jwtVerify(token, key, {
      algorithms: ["HS256"],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });

    if (
      typeof payload.sub !== "string" ||
      payload.sub.length === 0 ||
      typeof payload.schoolId !== "string" ||
      payload.schoolId.length === 0 ||
      !isUserRole(payload.role)
    ) {
      return null;
    }

    const cardCodeIssuedAt =
      typeof payload.cardCodeIssuedAt === "string" &&
      payload.cardCodeIssuedAt.length > 0
        ? payload.cardCodeIssuedAt
        : undefined;

    return {
      userId: payload.sub,
      schoolId: payload.schoolId,
      role: payload.role,
      ...(cardCodeIssuedAt !== undefined ? { cardCodeIssuedAt } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Generates a high-entropy 32-byte cryptographically random refresh token.
 */
export function generateRefreshToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

/**
 * Computes a keyed SHA-256 (HMAC-SHA-256) hex digest of a raw refresh token using JWT_REFRESH_SECRET.
 */
export function hashRefreshToken(
  rawRefreshToken: string,
  refreshSecret: string,
): string {
  return crypto
    .createHmac("sha256", refreshSecret)
    .update(rawRefreshToken, "utf8")
    .digest("hex");
}

export function generateRotationSalt(): string {
  return crypto.randomBytes(16).toString("base64url");
}

/**
 * The refresh token that replaces `rawRefreshToken`. Deriving it lets a retry get the same successor
 * again although only its hash is stored; it takes the raw token, the stored salt and the secret.
 */
export function deriveSuccessorToken(
  rawRefreshToken: string,
  rotationSalt: string,
  refreshSecret: string,
): string {
  return crypto
    .createHmac("sha256", refreshSecret)
    .update(`successor:${rotationSalt}:${rawRefreshToken}`, "utf8")
    .digest("base64url");
}

const TEMP_UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const TEMP_LOWER = "abcdefghijkmnopqrstuvwxyz";
const TEMP_DIGITS = "23456789";
const TEMP_SYMBOLS = "!@#$%&*?";
const TEMP_ALL = `${TEMP_UPPER}${TEMP_LOWER}${TEMP_DIGITS}`;

function pickRandomChar(alphabet: string): string {
  return alphabet[crypto.randomInt(0, alphabet.length)]!;
}

/**
 * Generates a readable, unambiguous 14-character temporary password guaranteed
 * to contain uppercase, lowercase, digit, and symbol characters.
 * Format: XXXX-XXXX-XXX! (e.g., K7mP-4xQ9-Rn2!)
 */
export function generateTemporaryPassword(): string {
  const chars: string[] = [
    pickRandomChar(TEMP_UPPER),
    pickRandomChar(TEMP_ALL),
    pickRandomChar(TEMP_LOWER),
    pickRandomChar(TEMP_UPPER),
    pickRandomChar(TEMP_DIGITS),
    pickRandomChar(TEMP_LOWER),
    pickRandomChar(TEMP_UPPER),
    pickRandomChar(TEMP_DIGITS),
    pickRandomChar(TEMP_UPPER),
    pickRandomChar(TEMP_LOWER),
    pickRandomChar(TEMP_DIGITS),
  ];

  // Fisher-Yates shuffle over the 11 alphanumeric characters using CSPRNG
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }

  const symbol = pickRandomChar(TEMP_SYMBOLS);
  return `${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8, 11).join("")}${symbol}`;
}

export const CARD_CODE_SCRYPT_PARAMS = {
  N: 16_384,
  r: 8,
  p: 1,
  keylen: 32,
  saltBytes: 16,
} as const;

const DUMMY_CARD_CODE_SALT = Buffer.from(
  "00112233445566778899aabbccddeeff",
  "hex",
);

function scryptAsync(
  password: string,
  salt: Buffer,
  keylen: number,
  options: crypto.ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, options, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });
}

/**
 * Generates a cryptographically random 6-digit numeric card code (100000..999999).
 */
export function generateStudentCardCode(): string {
  return String(crypto.randomInt(100_000, 1_000_000));
}

/**
 * A random barcode for a printed student card: it says nothing about the student, and the next card
 * gets another one. Digits only, because they give the widest bars and every scanner and keyboard
 * layout reads them alike.
 */
export function generateStudentCardBarcode(): string {
  return `${STUDENT_BARCODE_PREFIX}${crypto.randomInt(100_000_000_000, 1_000_000_000_000)}`;
}

/**
 * Hashes a 6-digit student card code with a per-code 16-byte random salt using Node's
 * built-in crypto.scrypt. Format: `scrypt$<N>$<r>$<p>$<saltHex>$<hashHex>`.
 */
export async function hashStudentCardCode(cardCode: string): Promise<string> {
  if (!/^\d{6}$/.test(cardCode)) {
    throw new Error("Kart kodu tam olarak 6 rakamdan oluşmalıdır.");
  }

  const salt = crypto.randomBytes(CARD_CODE_SCRYPT_PARAMS.saltBytes);
  const { N, r, p, keylen } = CARD_CODE_SCRYPT_PARAMS;
  const derived = await scryptAsync(cardCode, salt, keylen, {
    N,
    r,
    p,
    maxmem: 64 * 1024 * 1024,
  });

  return `scrypt$${N}$${r}$${p}$${salt.toString("hex")}$${derived.toString("hex")}`;
}

interface ParsedScryptHash {
  N: number;
  r: number;
  p: number;
  salt: Buffer;
  expected: Buffer;
}

function parseScryptCardCodeHash(raw: string): ParsedScryptHash | null {
  const parts = raw.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") {
    return null;
  }

  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const saltHex = parts[4] ?? "";
  const hashHex = parts[5] ?? "";

  if (
    !Number.isInteger(N) ||
    N < 1024 ||
    N > 65_536 ||
    (N & (N - 1)) !== 0 ||
    !Number.isInteger(r) ||
    r < 1 ||
    r > 16 ||
    !Number.isInteger(p) ||
    p < 1 ||
    p > 4 ||
    !/^[0-9a-f]{32,64}$/i.test(saltHex) ||
    !/^[0-9a-f]{64,128}$/i.test(hashHex)
  ) {
    return null;
  }

  return {
    N,
    r,
    p,
    salt: Buffer.from(saltHex, "hex"),
    expected: Buffer.from(hashHex, "hex"),
  };
}

/**
 * Constant-time verification of a 6-digit student card code against its stored scrypt hash.
 * Always executes a scrypt derivation even when the hash is null/malformed to avoid timing leaks.
 */
export async function verifyStudentCardCode(
  storedHash: string | null | undefined,
  candidateCode: string,
): Promise<boolean> {
  const parsed = storedHash ? parseScryptCardCodeHash(storedHash) : null;
  const isSixDigits = /^\d{6}$/.test(candidateCode);

  if (!parsed) {
    await scryptAsync(
      candidateCode || "000000",
      DUMMY_CARD_CODE_SALT,
      CARD_CODE_SCRYPT_PARAMS.keylen,
      {
        N: CARD_CODE_SCRYPT_PARAMS.N,
        r: CARD_CODE_SCRYPT_PARAMS.r,
        p: CARD_CODE_SCRYPT_PARAMS.p,
        maxmem: 64 * 1024 * 1024,
      },
    );
    return false;
  }

  const derived = await scryptAsync(
    candidateCode,
    parsed.salt,
    parsed.expected.length,
    {
      N: parsed.N,
      r: parsed.r,
      p: parsed.p,
      maxmem: 64 * 1024 * 1024,
    },
  );

  if (derived.length !== parsed.expected.length) {
    return false;
  }
  const matched = crypto.timingSafeEqual(derived, parsed.expected);
  return isSixDigits && matched;
}


