import { describe, expect, it } from "vitest";
import { loadConfig } from "./config";

const load = (coverBackfillConcurrency?: string) =>
  loadConfig({
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://localhost/sentetik",
    JWT_ACCESS_SECRET: "test-jwt-access-secret-minimum-32-characters!!",
    JWT_REFRESH_SECRET: "test-jwt-refresh-secret-minimum-32-characters!!",
    CORS_ORIGINS: "http://localhost:5173",
    API_PORT: "3000",
    COVER_BACKFILL_CONCURRENCY: coverBackfillConcurrency,
  }).coverBackfillConcurrency;

describe("COVER_BACKFILL_CONCURRENCY", () => {
  it.each([
    [undefined, 3],
    ["1", 1],
    ["5", 5],
    ["50", 5],
  ])("%s means %i books at once", (value, expected) => {
    expect(load(value)).toBe(expected);
  });

  it.each(["0", "-1", "üç"])("refuses %s", (value) => {
    expect(() => load(value)).toThrow("COVER_BACKFILL_CONCURRENCY");
  });
});
