# Changelog

All notable changes to **FARABİ (Bilgiyle Geleceğe)** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.5.0] - 2027-01-01

School handover readiness, automated daily backups, flexible book imports, physical inventory counts, damage & repair tracking, catalog list cover thumbnails, and DOS 20 shelf categories with Kiosk category browsing (PR #82–#95).

**Before upgrading:** Migrations `0015`–`0017` add physical inventory sessions, damage report tracking, and shelf category / Dewey metadata. `setup-pardus.sh` backs up the database and applies them automatically in one transaction.

### Added

- School administrators manage the accounts that run the library on the new page "Görevliler": they add librarians, duty students and further administrators, deactivate and reactivate them, and reset forgotten passwords. Until now an installation had only the one administrator account from `create-school-admin`. New accounts and resets come with a temporary password that is shown once and replaced at the first login. Nobody can deactivate their own account, so a school always keeps an administrator. In the API: `GET` and `POST /api/v1/staff`, `PATCH /api/v1/staff/:userId`, `POST /api/v1/staff/:userId/reset-password` (PR #82).
- When no administrator can sign in any more, the server command `src/cli/reset-admin-password.ts` gives one of them a temporary password ([docs/lan-deployment.md](docs/lan-deployment.md)) (PR #82).
- The server takes a backup every day by itself. The new container `farabi-backup` starts together with FARABİ and makes the day's backup right after the first start of a day, or within an hour after midnight on a server that is always on. `setup-pardus.sh` creates it, also when upgrading, and checks that the first backup works. Until now somebody had to add a line to `crontab`; it can be removed (PR #83).
- The book import reads lists that a school keeps itself, not only the MEB layout. It recognises headings such as "Kitabın Adı", "Yazarı", "Basım Tarihi" and "Kitabın Sayısı", also below a title line, and shows what it took each column for. "Kitabın Sayısı" adds that many copies of a book, up to 100 per row and 2,000 per import. In the API, `POST /api/v1/meb/import/preview` also answers `columns`, `incompleteRows` and `copiesToAdd`, and its rows and those of `POST /api/v1/meb/import/commit` have a `copyCount` (PR #84).
- Librarians and administrators correct a title on its page with "Bilgileri Düzenle": name, author, ISBN, publisher, year, edition, Dewey code, pages, type, and whether it can be lent. Until now a typing mistake could not be corrected. The dialog takes the ISBN from the USB scanner as soon as it is open. In the API, `PATCH /api/v1/materials/:id` can now empty the author (`author: null`) (PR #85).
- "Başka Rafa Taşı" in "Birimler" moves all books of the selected shelves to another shelf. A shelf with books could not be deleted, and its books could only be moved one by one. Lent copies move too, and so do archived ones, so the emptied shelf can be deleted. The dialog that says which shelves could not be deleted offers the move as well. In the API it is the action `move_copies` of `POST /api/v1/inventory/shelves/bulk` (PR #86).
- "Kitapları Rafa Yerleştir" in "Birimler" puts books on a shelf by scanning their labels one after another. Imported books have no shelf, and it could only be chosen on the page of each title. "Birimler" now says how many copies still have none. Scans wait in line while the server answers, and those that were not saved stay in sight until they are repeated. A book that is still recorded as lent out is pointed out. In the API it is `POST /api/v1/inventory/shelves/:id/copies`, and the list of shelves has an `unshelvedCopyCount` (PR #87).
- **Physical inventory count ("Envanter Sayımı"):** `school_admin` and `librarian` run barcode-driven stocktaking sessions, inspect matched, missing, misplaced, and unregistered items, reconcile copies (mark lost, move to shelf, restore found), and export an offline Turkish A4 PDF report. In the API: `GET`/`POST /api/v1/inventory/sessions`, `GET`/`PATCH /api/v1/inventory/sessions/:id`, `POST`/`GET /api/v1/inventory/sessions/:id/scans`, `GET /api/v1/inventory/sessions/:id/missing`, `POST /api/v1/inventory/sessions/:id/reconcile/{mark-lost,move-to-shelf,restore-found}`, and `GET /api/v1/inventory/sessions/:id/report/pdf` (migration `0015`, PR #88).
- **Damage & repair workflow ("Hasar & Onarım"):** `school_admin` and `librarian` log damaged books, track repair lifecycle statuses, resolve or withdraw copies, and download an offline Turkish A4 PDF report. In the API: `GET`/`POST /api/v1/damage-reports`, `GET`/`PATCH /api/v1/damage-reports/:id`, and `GET /api/v1/damage-reports/report/pdf` (migration `0016`, PR #89).
- **Turkish School Handover & Operations Guide:** Added [docs/devir-kilavuzu.md](docs/devir-kilavuzu.md) covering day-to-day library operations, server setup (Pardus/Linux & Windows), backup/restore, CLI commands, and troubleshooting (PR #90).
- **Catalog list cover thumbnails:** The Catalog list now displays book cover thumbnails directly—showing the real cached cover or a deterministic geometric SVG fallback (PR #94).
- **DOS 20 shelf categories & Kiosk category browsing:** Added standardized Turkish DOS 20 shelf categories (`810–819` Türk Edebiyatı, `820–899` Dünya Edebiyatı, `000–999`), automatic Dewey shelf suggestions during cataloging and placement, updated A4 3×5 QR shelf stickers, and category browsing in the login-free Kiosk (migration `0017`, PR #95).

### Changed

- FARABİ has a logo of its own: books on two shelves that read as an F and as a barcode. It replaces the door in the web app, on the social preview and in the READMEs, and browser tabs show it as an icon (PR #91).
- Rewrote both `README.md` and `README.en.md` for non-technical readers, placing the main hero image first, adding a help section, and removing unused screenshots (PR #91, #93).
- A barcode that is scanned while a dialog is open no longer starts a lookup behind it, and the Enter at the end of a scanned ISBN no longer saves the form for a new title (PR #85).
- A book without an author, or with a year that makes no sense such as `201`, is imported without that detail instead of being left out. The preview marks these rows as "Eksik bilgili" and shows them first, together with the faulty ones. Uploading the corrected list with "Yalnızca mevcut eserleri güncelle" fills in the missing authors, too. Years are also read from dates such as `15.03.2005` (PR #84).
- When the backup is late, "Ayarlar & Yedek" says which command to run on the server. The file `backups/farabi-backup.log` is no longer written; use `docker compose logs farabi-backup` (PR #83).
- The Docker stack may use about 1.3 GB of memory instead of 1.15 GB. The new container itself needs about 5 MB between backups (PR #83).

### Fixed

- Fixed the missing-book counter in stocktaking sessions so it counts only unscanned copies instead of matching the full expected count (PR #92).
- Fixed sub-pixel sticky bulk-bar clipping on mobile viewports in the Shelves panel (PR #95).

## [2.4.0] - 2026-12-28

Printed library cards with a login code, a read-only student portal, e-Okul student lists, book imports that no longer create duplicates, and faster covers (PR #72–#79).

**Before upgrading:** students sign in with the code on their printed card from this version on, and their passwords stop working. Print the cards in "Öğrenciler" right after the upgrade ("Kartsızlara Kart Bas"). Migration `0014` adds three columns to `students`; `setup-pardus.sh` applies it as usual.

### Added

- Librarians and administrators print student library cards in "Öğrenciler": for all students without one ("Kartsızlara Kart Bas"), for a class or a selection, or again for one student ("Kartı Yenile & Bas"). The A4 PDF has ten cards per page, each with name, class, a random Code 128 barcode (`STD` and twelve digits) and a new 6-digit card code. The server keeps only a salted hash of the code, so it cannot be shown again. Printing a card again asks first. One PDF holds up to 100 cards; with more students waiting, "Kartsızlara Kart Bas" prints the next 100 each time. In the API: `POST /api/v1/students/cards/issue-pdf`.
- The circulation desk and the barcode lookup recognise the barcode on these cards.
- Student lists from e-Okul can be imported as they are: "Öğrenci No" or "Okul No", the name in one column or two, class and section in one column or two. Students that exist keep their card, code and loans; new ones get their card from "Kartsızlara Kart Bas". Files with any other column, such as "T.C. Kimlik No", are still refused.
- A whole grade or a single section can be deactivated at once, for example after graduation. It is refused while one of the students has an open loan (`409 STUDENT_HAS_ACTIVE_LOANS`); the loan history stays. In the API: `POST /api/v1/students/bulk-deactivate`.
- Long lists have buttons for the first and last page and a field to jump to a page. The title search of the kiosk now has pages too; in the API, `GET /api/v1/kiosk/:schoolCode/search` takes `page` and answers with `page`, `limit` and `totalPages`.
- "Veri Aktarımı" has a second import type, "Yalnızca mevcut eserleri güncelle (yeni nüsha ekleme)": it fills in the missing ISBN, publisher and year of the school's titles from a MEB Excel file and adds neither copies nor titles. The preview lists the rows for which the school has no title. In the API: `mode: "update_metadata_only"` in `POST /api/v1/meb/import/commit` and `?mode=` in `POST /api/v1/meb/import/preview`; without it, imports add copies as before.
- The import preview warns how many rows without a "Demirbaş No" belong to titles the school already has, since each would add one more copy (`existingTitleBlankAssetRows`).

### Changed

- **Breaking:** the login screen has three tabs, "Görevli", "Öğretmen" and "Öğrenci". Students enter their school number and card code (`POST /api/v1/auth/student-card-login`); `POST /api/v1/auth/login` refuses student accounts. If the server has more than one school, students choose theirs from a list (`GET /api/v1/auth/schools`).
- **Breaking:** the student portal is read-only and has three pages: "Okuduklarım" (books borrowed and returned), "Ödünç & Rezervasyonlarım" and "Okulda Popüler Kitaplar". Renewals and reservations are made at the desk. The reading journal, goals, books from home, the reading feed and the digital card on the phone are gone from the portal; what students entered there stays in the database. In the API, students get `403` for changing their password, for making or cancelling reservations, for renewals and for all changes to reading entries, journals and goals, and nobody can join the feed or follow others any more.
- Books without a cover image show a generated one: title and author on a white band above geometric art in two colours, with the school's name in the corner. A book looks the same on every page.
- Missing covers are found faster: the server looks for up to three books at once (`COVER_BACKFILL_CONCURRENCY`, 5 at most) and starts one per second, the most that Open Library allows, instead of one after the other with a two-second break. "Eksik Kapakları İnternetten Tamamla" begins with the books that have an ISBN. When a source refuses or does not answer, the server waits and then tries one book at a time until it does.
- The server also looks for the covers of titles the school already has, as soon as an import or an edit saves their ISBN. So far it did so by itself only for new titles and changed ISBNs. Covers that staff uploaded or removed still never change.

- A student has at most one valid card. "Kartı İptal Et", a new card and deactivating the student end the old barcode, the old login code and the open sessions together. Library cards printed before this version keep working at the desk until the student gets a new card or the card is cancelled. "Öğrenciler" shows them as "Eski Kart · Giriş kodu yok".
- The button next to a student, "Kart Bas" or "Kartı Yenile & Bas", prints the new card. It replaces "Kart Üret / Yenile".
- **Breaking (API):** `POST /api/v1/students/:id/cards/revoke` cancels a student's card, whichever kind it is, and answers `{ revokedCardsCount, cardCodeRevoked }`. It replaces `POST /api/v1/students/:id/cards/:cardId/revoke`.

### Removed

- **Breaking (API):** "Parola Sıfırla" for students and `POST /api/v1/students/:id/reset-password`, since students no longer have a password. Teachers' passwords can still be reset.
- The older kind of card, which has no login code, is no longer made. "Seçili / Sınıf Kart PDF İndir" and the option of the student import to create cards are gone. **Breaking (API):** so are `GET` and `POST /api/v1/students/cards/pdf`, `POST /api/v1/students/:id/cards/issue`, and `issueCardsForNew` and `cardsIssuedCount` in `POST /api/v1/students/import/commit`.
- The setting for the students' reading feed in "Ayarlar & Yedek".

### Security

- Card codes are protected against guessing: attempts are limited per IP address and per student, and every failure gets the same answer, whether or not the student exists. Neither school numbers nor card codes are written to the logs.

### Fixed

- Importing a list again with ISBNs no longer adds a second title for books that were imported without one. They get the ISBN, and publisher and year if those were missing. Later imports recognise them with or without the ISBN, even if publisher or year is written differently.

## [2.3.0] - 2026-12-25

Pre-pilot hardening, teacher circulation, bulk shelf management, ISBN metadata auto-fill, automatic server cover backfill, editorial UI/UX & WCAG AA polish, and kiosk copy-visibility alignment (PR #47–#68).

### Added

- Added GNU AGPL v3 `LICENSE` (PR #67).

- Added 3D left-spine vector hardcover welcome book with centered Roman numeral page indicator (PR #47, #48).

- One-time `create-school-admin` ops command that creates the first school and its administrator inside the production `farabi-api` container (see `docs/lan-deployment.md`). It refuses to run once any school administrator exists.

- Librarians and administrators can close an open loan as lost ("Kayıp" in Ödünçler, or `POST /api/v1/circulation/loans/:id/lost`), after a confirmation and with an optional note. The book leaves the student's account, the copy becomes "Kayıp" and the reservation queue keeps waiting. Lost loans have their own filter and do not count as returned or read in reports, the monthly ranking or reading suggestions. If the book turns up, "Bulundu" next to the copy on its title page puts it back in use and offers it to the queue; the loan stays closed as lost.

- Librarians and administrators can lend books to teachers: "Öğretmene Ödünç Ver" on the circulation desk finds an active teacher of the school by name. The school's teacher limit (`maxTeacherLoans`, 5 by default) applies, along with the same overdue, same-title and reserved-copy rules as for students. Loans, the overdue report and its Excel file name the teacher, and Ödünçler can be searched by teacher name. Student assistants cannot lend to teachers or see the list; they can still take the books back. In the API: `teacherUserId` in `POST /api/v1/circulation/checkout`, and `GET /api/v1/circulation/teachers`.

- Librarians and administrators manage teacher accounts on the new "Öğretmenler" page (API: `GET` and `POST /api/v1/teachers`, `PATCH /api/v1/teachers/:userId`, `POST /api/v1/teachers/:userId/reset-password`). A new account gets a temporary password that is shown once and must be changed at the first login; the teacher can borrow books from the desk at once. Deactivating an account ends its sessions, closes the login and takes the teacher off the desk list; it is refused while the teacher has open loans (`409 TEACHER_HAS_ACTIVE_LOANS`). If the login also belongs to a student record, that record's reservations are cancelled and held copies go to the next student or back to the shelf. Reactivating restores the login with the old password, but no old session. "Parola Sıfırla" replaces an active teacher's forgotten password with a new temporary one, shown once, and ends the sessions at the school. It is refused for inactive teachers and for accounts that also have a staff or duty-student role at any school (`409`). Usernames and names containing a T.C. Kimlik No are refused.

- School administrators set how many books a teacher may have at once (1–100) in "Ayarlar & Yedek" (`maxTeacherLoans` in `GET` and `PATCH /api/v1/ops/policy`). Lending uses the new limit from the next loan on.

- School administrators see the date and age of the last server backup in "Ayarlar & Yedek". A `!` on that menu item warns when no backup is recorded or the last one is more than 75 hours old.

- Shelves are easier to manage in "Birimler": tabs with counts for all, active and inactive shelves, a one-click Aktif/Pasif switch in each row, and checkboxes with whole units or shelf rows selectable at once. "Aktife Al", "Pasife Al", "Toplu Düzenle" (unit and label) and "Sil" apply to the selection. Moving shelves to another unit moves their books too. Only shelves without any copy record are deleted; the others are listed with the reason and can be deactivated with one click. In the API: `POST /api/v1/inventory/shelves/bulk`.

- "Evden Kitap Ekle" and "Kitabı Düzenle" fill in title, author, publisher, year and page count from the ISBN, as soon as it is typed or scanned. The server looks in the school catalog, then among books found before, then at Google Books and Open Library; it sends them only the ISBN. New settings: `BOOK_METADATA_ONLINE` and `GOOGLE_BOOKS_API_KEY`, which Google Books needs (see `docs/lan-deployment.md`). Migration `0012` adds publisher, year and `isbn_unverified` to personal books, and a table of books found online.

- The server finds missing book covers at Open Library and, with an API key, Google Books. Titles added or imported with an ISBN get their cover in the background. For all others, administrators start "Eksik Kapakları İnternetten Tamamla" in "Ayarlar & Yedek", which shows its progress and can be paused, resumed and cancelled; without an ISBN it accepts a cover only if title and author clearly match. Covers that staff uploaded or removed are never changed, and the page of a title tells staff when its cover was added automatically. Without internet the job pauses. In the API: `GET`, `POST` and `PATCH /api/v1/inventory/cover-backfill`. Migration `0013` adds the columns and the job table; covers that exist now count as chosen by staff.

### Changed

- **UI/UX Editorial Polish, WCAG AA Contrast & 64 MB VRAM Cleanup (PR #68):** Fixed contrast across all 3 surfaces (`Kağıt`, `Gece`, `AMOLED`) × 8 accents (including `"Bitirdim"`, `ReportsPage` danger text, dark hover/focus tokens, and disabled states); removed heavy CSS filter/shadow overdraw in `styles.css` and `CameraBarcodeScannerModal`; flattened card-in-card nesting in `AppShell`; aligned `MyLibraryCardPage` header with `var(--farabi-primary)`; added 27 form label associations and fixed `<summary>` disclosure semantics; set `socialFeedEnabled` initial client state to `false`; tightened Turkish institutional microcopy (including kiosk shelf headings `"Bu Rafta Mevcut"` and `"Ödünçte"`); added browser `@media print` polish.
- **Breaking (API):** a new personal book needs a valid ISBN; `POST /api/v1/reading/entries` answers 400 without one. If neither the school nor the online sources know the ISBN, the book can still be typed in and is marked "ISBN doğrulanmadı". Books added earlier without an ISBN stay and can be edited. ISBNs are stored as ISBN-13, and other product barcodes are no longer taken for ISBNs.
- **Breaking (API):** the ISBN lookup is now `POST /api/v1/reading/isbn-lookup` with `{ "isbn": "…" }`, limited to 20 per minute and user. The old `GET ?code=` form is gone.
- Fetching a cover by ISBN also refuses addresses that resolve into the local network, and asks Google Books too if a key is set.
- Changes to a single shelf are now recorded in the audit log.
- The kiosk shows a shelf in two groups: "Şu An Bu Rafta (Mevcut)" with the copies ready to borrow, and below it "Bu Rafın Ödünçteki Kitapları (Ödünçte)" with the day each book is due back. Lost, withdrawn, damaged, reserved and reference-only copies are in neither. Nothing about the borrower or the loan is shown or sent.
- **Breaking (API):** `GET /api/v1/kiosk/:schoolCode/search` with `shelf` now answers `{ schoolCode, shelfCode, available, onLoan }`, each group with `items` (one per copy) and `total`, instead of a list of titles. Without `shelf` nothing changes.
- Loans in API responses and in the JSON backup have new `teacherUserId` and `teacherFullName` fields, and overdue report items have `teacherFullName`. Migration `0011` makes PostgreSQL refuse a loan with both a student and a teacher, or with a teacher of another school.
- Loans in API responses and in the JSON backup have a new `lostAt` field, and their `status` can be `lost`. For a lost loan `returnedAt` holds the time it was closed. Migration `0010` adds the column.
- Turning on the LAN HTTPS profile (`--with-tls`) now sets `COOKIE_SECURE=true`, and pages opened at `http://<LAN_IP>:8080` move to the HTTPS address. Install the school's root certificate on every computer that uses FARABİ, not only on phones. Kiosk links, printed shelf QR codes and `http://127.0.0.1` on the server keep working over HTTP; a browser that has already used HTTPS opens the kiosk over HTTPS, so that it can end a staff session left open. Nothing changes without `--with-tls`.
- All ten pop-up dialogs share one wrapper. They take the keyboard focus, keep Tab inside, close on `Esc` and return the focus to the button that opened them. `Esc` waits while a dialog is saving.
- **Breaking (API):** catalog, kiosk, discovery, reading-list, ISBN-lookup and cover-update responses no longer contain the cover image (`coverDataUrl`). They carry `hasCover` and `coverVersion`; the image is at `GET /api/v1/materials/:id/cover?v=<coverVersion>`, or `GET /api/v1/kiosk/:schoolCode/materials/:materialId/cover` for the kiosk. A page of 25 titles is now about 17 KB instead of several MB. Covers load as they scroll into view, and browsers keep them until they change.
- Migration `0009` rewrites the `school_materials` table once, covers included. While the upgrade runs, the server needs free disk space of about the size of that table, besides the backup.
- Upgrades with `setup-pardus.sh` back up the database first, apply all new migrations in one transaction and only then start the new version. If a migration fails, nothing is changed and the old version is started again.
- The API refuses to start on a database whose recorded migrations are older than itself.
- `restore-db.sh` takes a safety backup first and replaces the current database only after the restored one has been loaded and migrated. Restoring an older backup no longer leaves newer tables behind.
- **Breaking (API):** barcode lookup is now `POST /api/v1/barcode/lookup` with `{ "code": "…" }`. The old `GET ?code=` form is gone, so card tokens no longer appear in URLs.
- Deactivating a student now does everything in one transaction: revokes the library card, closes the login and its sessions, cancels open reservations and passes any held copy to the next active student. Reactivating reopens the login, but the student needs a new card. A student record linked to a staff account cannot be deactivated (`409 STUDENT_LINKED_TO_STAFF`).
- Returned titles skip inactive students in the reservation queue.
- Opening the kiosk (`/?kiosk=…`), from any screen or by scanning a shelf QR code, now signs out whoever is logged in on that browser. Leaving the kiosk always shows the login form.
- Logging out in one browser tab also closes the signed-in screen in the others.
- A temporary password handed out by staff now has to be changed at the first login. Until then the API answers every other request with `403 PASSWORD_CHANGE_REQUIRED` and the web app shows only the password form. Temporary passwords issued before this version are not affected.
- Student assistants get a "Barkod Sorgu" page for scans in place of the catalog, loans and reservations pages.
- Circulation desk: choosing a student moves the cursor to the book field, a student card can be scanned there to switch students, and `Esc` returns to the student field.
- The desk fields are emptied as soon as a code is submitted. If the server refuses it, the message names the code.

### Security

- Every page is sent with a strict Content-Security-Policy: only FARABİ's own files run, and inline scripts, `eval`, framing and other sites are blocked. API responses carry a policy that allows nothing.
- `setup-pardus.sh` refuses to start HTTPS without `COOKIE_SECURE=true`, and warns when it is `true` but HTTPS was not started.
- When a different user signs in in another tab, the first user's screen closes at once with a notice. A tab never sends or repeats a request as anyone but the user it shows.
- Withdrawing consent for the reading feed now works while the school has the feature switched off, and switching it on again does not bring the consent back. Giving and withdrawing consent are both recorded in the audit log.
- Logging out also closes a session whose last renewal never reached the browser.
- A password change can no longer overwrite a reset made by staff at the same moment.
- PostgreSQL itself now refuses to link a copy to another school's shelf, or a shelf to another school's unit.
- **Breaking (API):** `student_assistant` may now call only checkout, return, barcode lookup and its own account endpoints; every other authenticated route returns `403`, including routes added later. Its responses leave out `donorNote`, copy notes, grade and section, and a return names neither the borrower nor the next student in the queue.
- A logout the server does not confirm is no longer ignored. The user is warned, and the browser will not restore that session, even after a reload, until a retry succeeds or someone signs in.
- The kiosk refuses to open while a previous session cannot be closed.
- Login attempts can no longer dodge the rate limit with a forged `X-Forwarded-For` header, and repeated failures on one username are slowed down whatever IP they come from.
- API, nginx and PostgreSQL logs no longer contain search text, card tokens, student names or school numbers. Unexpected errors are logged by type, code and location only.
- Container logs in `docker-compose.lan.yml` are rotated (5 files of 10 MB per service).

### Fixed

- Aligned unauthenticated kiosk copy-visibility filtering across `GET /api/v1/kiosk/:schoolCode/overview`, general `search`, asset-number lookup, and `search?shelf=...` so `lost`, `damaged`, `under_repair`, `withdrawn`, `reserved`, deleted, and non-loanable available copies never inflate shelf or search counts (PR #68).
- The loans list no longer shows every open loan instead of the search result when the first, slower answer arrives late.
- The public kiosk answers `400` instead of `500` when its URL contains a NUL byte (`%00`).
- When PostgreSQL ends a checkout, return, renewal, reservation, copy change, MEB import or student update to resolve a deadlock, the API repeats it up to twice instead of answering `500` at once.
- Text on the login booklet and on the inactive step of the circulation desk now has WCAG AA contrast in all 24 theme combinations.
- Fields in the progress and reading-journal dialogs have labels that screen readers can announce.
- Catalog, kiosk, student, loan and copy search now ignore letter case the Turkish way whatever system PostgreSQL runs on: `ışık` finds `IŞIK`, `ÇALIKUŞU` finds `Çalıkuşu`, `istanbul` finds `İSTANBUL`. `İ`, `I`, `ı` and `i` count as one letter, so that foreign titles are still found. Title searches use an index, so they stay fast in large catalogues.
- Reloading a page while its session was being renewed no longer signs the user out on every device. The same renewal can be repeated for 15 seconds; any older token, or a later repeat, still ends all of the user's sessions at that school.
- When a student with a book held for them borrows another copy of the same title, the held copy now goes to the next active student in the queue, or back to the shelf. Before, it stayed "Rezerve" with no owner.
- New copies, copies imported from a MEB file and copies restored from lost, withdrawn, damaged or repair status are now held for the first active student in the queue. Before, anyone could borrow them first.
- Adding or importing copies of a title while it is being borrowed no longer fails with a database deadlock (`500`).
- A scan made while a checkout or return is still running is no longer dropped silently. The desk lists it as not saved until it is scanned again or the warning is closed.
- The return condition goes back to "İyi" after every return, so "Hasarlı" no longer carries over to the next book.
- The desk no longer accepts ISBNs or asset codes as a school number.
- When a session can no longer be renewed, the user is returned to the login form with an explanation instead of staying on a screen where every action fails. Changing the password also renews an expired session first.
- Scanning a shelf QR code in the top-bar lookup now shows its result; before, nothing appeared.
- Two student imports that collide now return `409 STUDENT_IMPORT_CONFLICT` instead of `500`; nothing from the losing import is saved.
- `GET /api/v1/reading/discover` no longer loads every book cover in the school into memory. Titles are ranked in PostgreSQL without reading any cover, which stops the API running out of memory when a class opens the catalog together.
- The documented backup cron entry now logs to `backups/farabi-backup.log` inside the project folder, so it runs for non-root users.

## [2.2.0] - 2026-12-21

Physical Shelves, Vector QR Stickers, Break-Time Kiosk Mode & UX Polish release spanning Phases A–B.

### Added

- **Phase A — Dark/AMOLED Accent Fix, 100% Zoom Scaling, Bidirectional 3D Book, ISBN Cover Fetch, Personal-Book Validation/Edit & Similar-Author Recs (PR #39):** Bidirectional CSS-transition book cover hinge & turning-leaf page flips (zero `@keyframes`/`backdrop-filter`); SSRF-hardened 1-click Open Library ISBN cover fetch cached locally (`POST /api/v1/inventory/materials/:materialId/cover/fetch-isbn`) + distinct 3-variant `BookCover` fallbacks; linear `O(n)` ISBN-10/ISBN-13 checksum validation & `EditPersonalBookModal`; offline Turkish/world literary author-similarity clusters (`author-similarity.ts`).
- **Phase B — D&R-Style Physical Shelf Coding, Vector QR Sticker PDF & Break-Time Kiosk Mode (PR #40):** SQL migration `0005_physical_shelves_and_kiosk.sql` (`schools.kiosk_enabled`, `shelf_locations`, `copies.shelf_location_id`); zero-dependency pure TypeScript ISO/IEC 18004 QR matrix encoder (`qr-matrix.ts`); idempotent D&R batch shelf grid generator (`A1..D4`, max 120/batch); offline A4 3×5 vector QR shelf sticker PDF with bundled DejaVu Sans fonts & 4-module quiet zone; copy shelf assignment, catalog/barcode shelf badges & return-desk shelving prompts; login-free, read-only, strictly zero-PII/zero-`donorNote` **Teneffüs Raf Bulucu (Kiosk)** (`/?kiosk=<schoolCode>&shelf=<CODE>`) with school-admin kill-switch in `Ayarlar & Yedek`.

### Fixed / Changed

- Fixed `styles.css` specificity so all 8 accents update across `Kağıt`, `Gece`, and `AMOLED` (24/24 WCAG AA); dynamic sidebar version via `__APP_VERSION__`; comfortable 100% desktop scaling.

## [2.1.0] - 2026-12-20

Identity, Theme Engine, Offline Book Covers & School Reading Culture release spanning Phases A–B.

### Added

- **Phase A — 3×8 Theme Engine, Interactive Book, Multi-School Logo & Daily Quotes (PR #36):** Prosona-inspired 3 surface modes (`Kağıt`, `Gece`, `AMOLED` `#000000`) × 8 WCAG AA accent colors (defaulting to warm `Kiremit`) with zero-FOUC pre-paint sync and preserved `.barcode-light-lock` protection; closed-to-open cloth-bound `FarabiWelcomeBook` with top-spine bookmark and lightweight CSS transitions (zero `@keyframes`/`backdrop-filter`); multi-school logo support (`0003_school_logo.sql`, `PUT/DELETE /api/v1/ops/school-logo` with strict PNG/JPEG/WebP magic-byte verification, SVG rejection, `128 KB` cap, live `<SchoolLogoBadge />` with monogram fallback); and 32 offline Turkish/world literary quotes (`getDailyLiteraryQuote`).
- **Phase B — Offline Book Covers, Monthly Readers A4 PDF & Donation Bridge (PR #37):** Tenant-scoped offline book cover storage (`0004_covers_and_donations.sql`: `school_materials.cover_data_url` + `copies.donor_note`), shared strict raster image validator (`<= 180 KB` covers, strict base64 padding & magic-byte checks), client-side `<canvas>` cover compression in `MaterialDetailPage`, `Ayın Okurları` 4th sub-tab in `ReportsPage` with 1-click offline Turkish UTF-8 A4 award sheet PDF (`GET /api/v1/reports/monthly-readers` & `/pdf`), KVKK-safe `Bu Ayın En Aktif Sınıfı` aggregate badge on `StudentReadingHomePage`, and copy donation attribution (`Bağış Nüshası`) + personal-book donation encouragement banner.

### Changed

- Refreshed the visual identity, theme customization, multi-school branding, cover rendering, and school reading-culture workflows into **v2.1.0** while preserving strict `school_id` isolation, KVKK defaults, and legacy-PC performance constraints.

## [2.0.0] - 2026-12-20

Student Reading Platform & Editorial UI release spanning Phases A–C.

### Added

- **Phase A — Interactive Welcome Book & Editorial Covers (PR #32):** Zero-CDN system serif typography (`.font-editorial`), interactive 4-spread `FarabiWelcomeBook` (`Neden Fârâbî?`, `Öğrenciler İçin`, `Kütüphane ve Okul İçin`, `Pilot Uygulama ve Açık Kaynak`) with split desktop / mobile-first login layout, zero-network 2:3 Dewey cloth-bound `BookCover` (`sm`/`md`/`lg`) across student catalog/detail/loans, and warm Turkish student micro-copy (zero legacy-PC CSS violations).
- **Phase B — Hardcover-Inspired Personal Reading Hub, Private Journal & Annual Goals (PR #33):** SQL migration `0001_student_reading_journal.sql` (`materials.page_count`, `reading_entries`, `reading_progress_logs`, `reading_journals`, `reading_goals`), owner-only & multi-tenant `/api/v1/reading/*` API with checkout auto-sync, **Okuma Alanım** (`Şu An Okuyorum`, page progress bar, monthly stats, annual reading goal, returned-book completion prompts) and **Kitaplığım** (4 shelves, 1–5 star ratings, strictly private notes/quotes, off-catalog personal books).
- **Phase C — Offline Discover, KVKK-Safe Opt-In Peer Feed & Home ISBN Scan (PR #34):** SQL migration `0002_discovery_and_optin_social.sql` (`schools.social_feed_enabled`, `reading_social_profiles` defaulting `social_opt_in = false`, `student_follows`), 100% offline Dewey/author recommendation engine (`GET /api/v1/reading/discover`), linear `O(n)` student ISBN lookup with offline `CameraBarcodeScannerModal` inside `+ Evden Kitap Ekle`, structured milestone-only peer activity feed (zero DMs/comments/journal exposure) with school-admin kill-switch in `Ayarlar & Yedek`, and full PostgreSQL 16 + Playwright E2E regression coverage.

### Changed

- Refreshed the student login experience, catalog/detail/loan covers, and personal reading workflows into the cohesive **v2.0.0** Student Reading Platform while preserving strict `school_id` isolation, KVKK defaults, and legacy-PC performance constraints.

## [1.2.0] - 2026-12-20

Modern Academic Library UI/UX overhaul across the staff shell, librarian screens, and student experience.

### Changed

- **Modern Academic Library Design System & AppShell (PR #28):** Warm Ivory default light theme & Reading Room Anthracite dark theme with WCAG AA contrast, zero-CDN `tabular-nums` typography, zero-dependency inline monochrome SVG icon set (`Icons.tsx`), full-height `240px` grouped staff sidebar (`Günlük İşlem`, `Koleksiyon`, `Yönetim`), top-bar global `BarcodeLookupBar` with anchored result popover, single-row mobile header with `Hesap` menu, and refreshed `LoginPage` (preserving `v1.0.1` `.barcode-light-lock` protection and zero legacy-PC CSS violations).
- **Librarian Screens Overhaul & Complete Turkish Audit Labels (PR #29):** State-driven 2-step Circulation Desk with Selected Student Banner and non-truncating camera inputs, compact single-row Students table with viewport-clamped `İşlemler` (`⋯`) menu, zero-network typographic Dewey spine badges (`000`–`900`) in Catalog, empty states with **Dolaşım Masasına Git** CTA in Loans/Reservations, 3-tab Reports (`Genel Bakış`, `Gecikmeler`, `Dönem Sonu İlişik Kesme`), 2-column Settings & Backup layout, and 100% Turkish mapping for all emitted `audit_logs` action keys (including `AUTH_LOGIN`).

### Added

- **Editorial Student Experience & Visual QA Suite (PR #30):** Lightweight **Kişisel Kitaplık Özeti** strip, Dewey-spine discovery card grid and type filter pills, `O(1)` due-date countdown/overdue pills (`Bugün son gün`, `X gün kaldı`, `Gecikti`), physical-ratio Digital Library Card with Academic Navy editorial header and preserved `#FFFFFF` Code 128 quiet zone in both normal view and **Okutma Modu**, `>= 56px` safe-area mobile bottom navigation, and expanded Playwright visual/overflow regression suite at `1366×768` and `375×812` in both themes.

## [1.1.0] - 2026-12-20

Phase 4 school automation & LAN TLS release.

### Added

- **Bulk Student Excel Import & Class-Filtered Card PDF (PR #24):** Preview → transactional Commit flow with strict 4-column KVKK allowlist (`Okul No`, `Ad`, `Soyad`, `Sınıf / Şube`), safe grade promotion preserving active loans and existing library cards, auto-issuance of `frb_card_` tokens for new students, and class/section-filtered A4 2×4 student card PDFs.
- **Offline Camera Barcode Scanner & Optional LAN HTTPS/TLS Profile (PR #25):** Client-side Code 128 + EAN-13/EAN-8 camera scanner (`BarcodeDetector` + lazy-loaded `@zxing/library` ~5 fps fallback) integrated into Circulation Desk, Catalog, and Quick Lookup alongside USB HID support; optional `--with-tls` offline OpenSSL CA/SAN setup (`https://<LAN_IP>:8443`) for mobile LAN camera access.
- **End-of-Term Clearance Report & Student Password Reset (PR #26):** Class-filtered end-of-term clearance UI and formula-safe `.xlsx` export, librarian/admin one-time student password reset & account activation, and self-service `Parola Değiştir` modal with full Turkish audit labels.

### Security

- Strict student-only role guard on staff password reset/activation, CSPRNG one-time temporary password generation, automatic refresh-token revocation on password change/reset, and `Cache-Control: no-store` on credential responses.
- Strict 4-column KVKK allowlist on bulk student Excel import and formula-injection neutralization on clearance `.xlsx` export.
- Optional offline OpenSSL CA/SAN LAN HTTPS/TLS profile (`--with-tls`) for secure camera access on isolated school networks.

## [1.0.1] - 2026-12-19

### Fixed

- Hardened digital library card Code 128B barcode quiet zones against Chromium/Cromite/Samsung Internet Auto-Dark and Force-Dark inversion by adding a `.barcode-light-lock` utility (`color-scheme: only light`, `forced-color-adjust: none`, explicit `#ffffff`/`#000000`) to `Code128Barcode` (container and `<svg>`) and the full-screen `Okutma Modu (Büyüt)` scan overlay, complementing the existing `<meta name="color-scheme" content="light dark" />` declaration and ISO/IEC 15417 `>= 10`-module `#ffffff` SVG quiet zone.

## [1.0.0] - 2026-12-19

First production release of FARABİ for isolated school LANs (Pardus 23 / Debian 12, legacy 3–4 GB RAM PCs), completing Phases 1–3.

### Added

- **Authentication, RBAC & Multi-Tenancy:**
  - Strict school-isolated tenant scoping (`school_id`) across all school-scoped database tables and queries.
  - Argon2id password hashing and rotating `HttpOnly` refresh cookies with reuse detection.
  - Five-role RBAC model: `school_admin`, `librarian`, `student_assistant`, `student`, and `teacher`.
  - Append-only, non-PII `audit_logs` table tracking sensitive operations.
- **Catalog, Inventory & USB HID Scanning:**
  - `Material != Copy` domain model separating bibliographic records from physical book copies.
  - Library units and shelf location management.
  - Automatic and manual asset barcode assignment, keyboard-wedge USB HID scanner lookup, and Turkish-aware search.
- **Circulation & FIFO Reservations:**
  - Atomic 2-scan checkout and 1-scan return workflows.
  - Configurable renewal limits and overdue checks.
  - Transactional FIFO reservation queue with automatic promotion when a copy is returned.
- **MEB Excel Transfer & Offline Label Printing:**
  - MEB 6-column `.xlsx` preview/commit import and export with formula-injection neutralization.
  - Offline A4 Code 128 book label PDF generation using bundled `DejaVuSans` UTF-8 Turkish fonts.
- **Student Registry & Digital Library Cards:**
  - Staff student CRUD with soft-delete (`is_active = false` / `deleted_at`) semantics.
  - Atomic, revocable cryptographic library cards (`frb_card_` + 24-byte `base64url`) with automatic revocation on rotation or student deactivation.
  - Printable A4 2×4 student library card PDFs.
- **Mobile-First Student Experience:**
  - Pure offline TypeScript ISO/IEC 15417 Code 128B SVG renderer with dark-mode-safe white quiet zone.
  - Full-screen `Okutma Modu (Büyüt)` for reliable barcode scanning from student phones.
  - Mobile bottom navigation with zero overflow at `375×812`.
- **Reports, Policy Settings & Safe Backups:**
  - Overview KPIs, `Europe/Istanbul` 6-month circulation trend chart, top borrowed materials, and overdue `.xlsx` export.
  - `school_admin` circulation policy editor persisted in `schools.settings_json`.
  - Turkish audit activity feed and KVKK-safe tenant JSON snapshot export.
- **School LAN & Pardus 23 Deployment Kit:**
  - Multi-stage Dockerfiles for `@farabi/api` and `@farabi/web`.
  - Nginx LAN reverse proxy with `client_max_body_size 10m` and dynamic Docker DNS resolution.
  - Low-RAM `docker-compose.lan.yml` stack capped at `~1.15 GB` total RAM.
  - One-command `scripts/ops/setup-pardus.sh` installer with `LAN_IP` CORS and `schema_migrations` tracking.
  - 14-day rotating `pg_dump`/`pg_restore` backup and recovery scripts (`scripts/ops/backup-db.sh`, `scripts/ops/restore-db.sh`).
  - End-to-end LAN deployment guide in `docs/lan-deployment.md`.
