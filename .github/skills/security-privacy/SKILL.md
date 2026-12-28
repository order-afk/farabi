---
name: security-privacy
description: KVKK data minimization (zero T.C. Kimlik No), Argon2id password hashing, 15m JWT + rotating 7d refresh tokens, Fastify RBAC preHandler, revocable card tokens, and synthetic test data rules.
---

# Auth, RBAC, KVKK & Security

This skill defines non-negotiable security and privacy controls for **FARABİ**.

## 1. KVKK & Data Minimization
- **Zero `T.C. Kimlik No`:** Never request, accept, store, index, or log Turkish National ID numbers anywhere in the database, API payloads, Excel imports, or logs.
- **Minimal Student Fields:** Store only `school_number`, `first_name`, `last_name`, `grade`, `section`, and `is_active` / `deleted_at`.
- **Synthetic Data Only:** All database seeds, test fixtures, screenshots, and CI examples must use clearly synthetic student names and IDs until formal school approval. Never commit real student or staff records.
- **Teacher Accounts:** Store only the full name and username. Refuse an eleven-digit number in either. Usernames are unique across schools, so a conflict says only that the name is taken. Names, usernames and temporary passwords never go to logs or `audit_logs`.
- **Staff Accounts:** The same rules as for teachers. `audit_logs` additionally names the role.

## 2. Authentication & Session Lifecycle
- **Password Hashing:** Hash all user passwords with **Argon2id** (`argon2` or `@node-rs/argon2`). Never use MD5, SHA, or plain bcrypt without strong cost parameters.
- **Tokens:**
  - **Access Token:** Short-lived JWT (`15m` TTL) containing `user_id`, `school_id`, and `role`.
  - **Refresh Token:** `7d` TTL, stored as a cryptographic hash in PostgreSQL, and **rotated on every refresh** (invalidate used token; revoke token family on reuse detection, except that the immediately previous token gets the same successor again for 15 seconds).
  - **Web Transport:** Deliver refresh tokens via `HttpOnly; SameSite=Lax; Path=/api/v1/auth` cookies (set `Secure` when served over HTTPS).
- **Temporary Passwords:** Staff-issued passwords set `users.must_change_password`; `requireAuth` then allows only `auth/me` and `auth/change-password`.
- **Rate Limiting:** Apply strict rate limiting on `/api/v1/auth/login` and `/api/v1/auth/refresh` (via `@fastify/rate-limit`) to mitigate brute-force attempts.

## 3. Backend-Enforced RBAC & Tenant Isolation
- Enforce role checks on the backend using Fastify `preHandler` hooks (never rely on frontend UI hiding).
- **Student Data Isolation:** A `student` or `teacher` may only read their own loans, reservations, and digital card. They must never access other students' borrowing histories.
- **Restricted `student_assistant`:** Duty students (*Nöbetçi Öğrenci*) may only execute checkout, return, and inventory scan endpoints. Block access to user management, `schools.settings_json`, Excel import/export, `audit_logs`, and copy deletion.
- **Staff accounts** (`school_admin`, `librarian`, `student_assistant`) are managed by `school_admin` only. Nobody deactivates or resets their own account, and `lockStaffForAdmin()` locks the acting administrator together with the target, so a school never loses its last administrator. Keep both when adding such an action. A password works at every school, so an account with a membership elsewhere is not reset here.
- **Way back in:** `src/cli/reset-admin-password.ts` on the server is the only way to a password without an account. Never add one to the web app or the API.

## 4. Revocable Student Cards
- **One valid card per student:** Printing, cancelling and deactivating all go through `endStudentCardsInTx()`, which ends the barcode, the login code, any `frb_card_` card and the student's sessions together. A lost card must stop working at the desk and at the login at once.
- **Printed card:** a random barcode (`generateStudentCardBarcode()`) and a random 6-digit code. Store only the code's salted `scrypt` hash; show the code only on the PDF. Without `card_code_hash` the barcode is not valid either.
- **Older `frb_card_` cards:** made before v2.4.0 and no longer issued. The desk accepts them while `library_cards.status` is `active`; they have no login code.
- Students sign in with school number and card code only. They have no password, so never offer to reset one.
