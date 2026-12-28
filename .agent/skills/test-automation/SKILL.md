---
name: test-automation
description: Vitest unit/integration testing, Playwright Web + USB HID timing simulation, mandatory regression cases, and GitHub Actions CI quota discipline.
---

# Test Automation & CI Quota Discipline

This skill governs automated testing across `packages/farabi-shared`, `apps/farabi-api`, and `apps/farabi-web`.

## 1. Test Stack
- **Vitest:** Unit tests for shared Zod schemas, barcode parsers, MEB Excel validation, and Fastify + PostgreSQL integration tests (against a real PostgreSQL 16 test database, not mocked SQL).
- **Playwright:** End-to-end Web tests, including **USB HID scanner timing simulation** (dispatching rapid `< 50 ms` keystrokes + `Enter` to verify focus-resilient scanning without breaking normal form inputs).
  - Import `test` and `expect` from `tests/e2e/fixtures.ts`, never from `@playwright/test`: it fails a test on any Content-Security-Policy violation.

## 2. Mandatory Regression Test Suite
Before any pilot release or circulation/auth PR merge, these regression scenarios must be covered and passing:
1. **Concurrent Double-Loan (`409 Conflict`):** Two simultaneous checkout requests for the same `copy_id` result in exactly one `200`/`201` loan and one `409 Conflict` (verified via `SELECT ... FOR UPDATE` + partial unique index).
2. **Cross-School Access Denial:** Authenticated user from School A attempting to read/mutate a copy, student, or loan belonging to School B is rejected (`403`/`404`) with zero data leakage.
3. **4th-Book Limit (`422 Unprocessable Entity`):** Student with 3 active loans attempting a 4th checkout is rejected with `422` and a Turkish (`tr-TR`) error message.
4. **Revoked Card Rejection:** The barcode, login code and open session of a cancelled or replaced student card fail immediately, and so does a revoked `frb_card_` token.
5. **Corrupted EAN-13 Handling:** Scanning an ISBN with an invalid check digit returns `unknown` from the barcode parser and never creates/matches a malformed catalog record.

## 3. GitHub Actions CI Quota Discipline
Keep CI fast, predictable, and within free-tier GitHub Actions minutes across the workflow suite:
- **Required PR Gate (`web-api-ci.yml`):** Every PR runs `pnpm run skills:check`, `typecheck`, `lint`, Vitest unit/API integration tests, production build, and Playwright Chromium E2E smoke tests without a `paths` filter so required `main` ruleset checks always report.
- **Scoped / Scheduled Workflows:**
  - `db-migration-ci.yml` runs on database/schema/shared changes and `main`.
  - `lan-stack-smoke.yml` installs the Docker stack with the official images, takes the daily backup and restores one; it runs on changes to `docker/`, `docker-compose.lan*.yml` and `scripts/ops/`.
  - `security-qa.yml` runs on every PR, `main`, and weekly schedule.
- Always enforce `pnpm run skills:check` on every pull request so `.github/skills/`, `.claude/skills/`, and `.agent/skills/` never drift from `skills/`.
