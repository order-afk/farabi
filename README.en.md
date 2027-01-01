<p align="right"><a href="README.md">Türkçe</a> | English</p>

<p align="center"><img src="docs/assets/readme/logo.svg" width="88" height="88" alt="FARABİ logo: books on two shelves that form the letter F and a barcode, with one book leaning over"></p>

<h1 align="center">FARABİ</h1>

<p align="center"><b>Which book is where, who has it, and when is it due back?</b><br>Free, open-source software for school libraries in Türkiye.</p>

<p align="center">
  <a href="#installation"><img src="docs/assets/readme/install-en.svg" height="64" alt="Set it up at your school: free for Pardus and Windows"></a>
</p>

<p align="center">
  <img src="docs/assets/readme/hero.png" width="840" alt="A shelf full of books with a single gap. An arrow leads from the gap to a FARABİ card with the title, the shelf and the day the book is expected back">
  <br>
  <sub>The answer to the gap on the shelf: the book is on loan, and <i>Tahmini dönüş</i> is the day it is expected back. The card is from FARABİ's own screen; the shelf is a drawing, the books and dates are examples.</sub>
</p>

<p align="center">
  <a href="CHANGELOG.md"><img alt="Latest version" src="https://img.shields.io/github/v/tag/order-afk/farabi?sort=semver&style=flat&label=version&labelColor=1F1C18&color=A34323"></a>
  <img alt="No internet needed for daily use" src="https://img.shields.io/badge/internet-not%20needed%20day%20to%20day-0B525B?style=flat&labelColor=1F1C18">
  <img alt="Never asks for a national ID number" src="https://img.shields.io/badge/national%20ID-never%20asked-0B525B?style=flat&labelColor=1F1C18">
  <img alt="Interface language: Turkish" src="https://img.shields.io/badge/interface-Turkish-0B525B?style=flat&labelColor=1F1C18">
  <a href="LICENSE"><img alt="License: GNU AGPL v3" src="https://img.shields.io/badge/license-AGPL--3.0-0B525B?style=flat&labelColor=1F1C18"></a>
</p>

<p align="center">
  <a href="#how-it-works">How it works</a> |
  <a href="#who-sees-what">Who sees what</a> |
  <a href="#features">Features</a> |
  <a href="#installation">Installation</a> |
  <a href="#questions">Questions</a> |
  <a href="#help-and-contributing">Help</a> |
  <a href="#development">Development</a>
</p>

## Why FARABİ?

When a library keeps its records in a notebook, “Where is this book?” is answered by leafing through pages. FARABİ takes
the notebook's place. Books are lent and returned by scanning a barcode, like at a supermarket till, and the program keeps
the record.

- **Books can be found.** A student types the title and sees which shelf the book is on, or that it is on loan.
- **Late books are not forgotten.** One list shows who still has which book, and it downloads as an Excel file.
- **It works when the internet is down.** The program runs on one computer at the school; the others open it in a browser
  over the school network.
- **An old computer is enough.** It was made with library PCs of 3–4 GB of memory in mind. The browser has to be up to date.
- **Student data stays at the school.** The national ID number is never asked for.

The first pilot installation was prepared for Farabi Anadolu Lisesi, a high school in Düzce, Türkiye.

### No Dedicated Server Needed — Runs on Your Library PC

You do not need a separate server, cloud hosting, or modern hardware. FARABİ installs directly on the school's **existing
library PC** (Pardus / Linux, or Windows with Docker Desktop + WSL2) and runs **offline** for daily library work:

- **Proven on older school hardware:** Capped at ~1.3 GB RAM total and compatible with 64 MB VRAM; verified on a 2008 Intel
  Core 2 Duo, 4 GB DDR2 RAM, mechanical HDD, running Pardus 25.2 Xfce.
- **MEB network friendly:** Where external Docker repositories hit 503 or SSL blocks on MEB school networks, Docker installs
  directly from Pardus's own repository: `sudo apt install -y docker.io docker-compose`
- **Optional LAN sharing:** Other school PCs and tablets on the same local network can open the Kiosk or staff screens via
  the library PC's local IP, with no separate server machine required.

## How it works

Lending a book takes two scans:

<p align="center"><img src="docs/assets/readme/steps.png" width="840" alt="Three steps: a barcode reader scans the student's card, then the label on the book, then the due date appears"></p>

1. **Scan the student's card.** FARABİ prepares the cards, and the school prints them.
2. **Scan the label on the book.** The barcode labels are printed from FARABİ, too.
3. **The book is lent.** The due date appears on the screen, and students see it on their own page.

When the book comes back, scanning its label is enough. If somebody is waiting for it, the screen says so.

## Who sees what?

### Everybody, during a break: the shelf locator

No sign-in is needed. It shows which shelf a book is on and whether it is available, and **never who borrowed it**.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/locator-dark.png">
    <img src="docs/assets/readme/locator-light.png" width="840" alt="A search for “se” in the shelf locator: four books with their covers, whether they are on the shelf or on loan, and their shelf codes">
  </picture>
</p>

<sub>On the screen: <i>Rafta</i> is on the shelf, <i>Ödünçte</i> is on loan, and the red square is the shelf code.</sub>

### Library staff: the circulation desk

Lending and returning happen on one screen. Without a barcode reader, the school number and the book number can be typed.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/desk-dark.png">
    <img src="docs/assets/readme/desk-light.png" width="840" alt="The circulation desk: the selected student, the field for scanning a book, and the loan and the return made a moment ago">
  </picture>
</p>

<sub>On the screen: <i>Ödünç Ver</i> is lend, <i>İade Al</i> is return, and <i>Son Teslim Tarihi</i> is the due date.</sub>

<table>
  <tr>
    <th width="40%">Students</th>
    <th width="60%">Librarians and administrators</th>
  </tr>
  <tr>
    <td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/phone-dark.png"><img src="docs/assets/readme/phone-light.png" width="250" alt="The student portal: the borrowed book, its due date, and the book the student is waiting for"></picture></td>
    <td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/reports-dark.png"><img src="docs/assets/readme/reports-light.png" width="400" alt="Reports: numbers of titles, loans and late books, and a chart of loans and returns by month"></picture></td>
  </tr>
  <tr>
    <td valign="top">They sign in with school number and card code and see their loans, due dates and the books they have read.</td>
    <td valign="top">They see the numbers of books and loans, what is late, what was not returned by the end of term, and the readers of the month.</td>
  </tr>
</table>

<sub>All screens are from the app itself. The students are made up and the books are examples.</sub>

<details>
<summary><b>More screens</b></summary>

<br>

**Okuduklarım (books I have read).** What the student has borrowed and returned. FARABİ draws a cover for books without one.

![The page Okuduklarım in the student portal](docs/assets/student-read-books.png)

**Shelves.** Shelves are created and edited in bulk, and each gets a printed QR label.

![The list of shelves with the button for QR labels](docs/assets/shelves-and-qr.png)

**Appearance.** Kağıt (paper), Gece (night) and AMOLED, each with eight accent colors.

![The Kağıt, Gece and AMOLED surfaces side by side](docs/assets/theme-engine.png)

</details>

## Features

| Feature | What it does |
|---|---|
| **Starts from your lists** | Imports books from the Ministry's Excel layout (MEB) or custom school headers, and students from e-Okul. Shows a preview first; book metadata can be edited afterwards. |
| **Cards and labels** | Prepares student cards, book barcode labels and updated A4 3×5 QR shelf stickers as PDFs. |
| **Reservations** | Keeps a queue for a book on loan. When it comes back, it is held for the next student. |
| **Periods and limits** | The school sets the loan period, renewals and the number of books per person. Teachers have a limit of their own. |
| **Shelves and DOS 20** | Standardized Turkish DOS 20 shelf categories (`810–819` Turkish Literature, `820–899` World Literature, `000–999`), automatic Dewey shelf suggestions, scan-to-shelf placement, and “Move to Another Shelf”. |
| **Shelf locator (Kiosk)** | Login-free browsing by category or title; never shows who borrowed a book. |
| **Physical inventory** | Barcode stocktaking sessions list missing, misplaced and unregistered books with offline Turkish A4 PDF reports (`school_admin` and `librarian`). |
| **Damage, repair and loss** | Tracks damaged book repairs with offline Turkish A4 PDF reports (`school_admin` and `librarian`). Lost books leave the student's account and can be restored if found. |
| **Reports** | Late books and end-of-term unreturned books as Excel files, the readers-of-the-month award as a PDF. |
| **Staff accounts** | Administrators, librarians and duty students each see only their own screens. Keep at least two administrators; a server CLI recovers access if locked out. |
| **Book covers** | Catalog list shows cover thumbnails directly (cached cover or deterministic geometric SVG fallback). Missing covers are fetched online when available. |
| **Automatic backups** | `farabi-backup` takes a daily backup automatically without crontab and keeps it for 14 days. |

**Limits to know about:**

- It opens only on devices connected to the school network; students cannot reach it from home.
- The interface is in Turkish only. There is no phone app; everything opens in a browser.
- Students cannot renew or reserve books in the portal; both are done at the desk.
- Scanning with the camera of a phone or tablet needs HTTPS on the school network (`--with-tls`). A USB barcode reader does
  not.
- Backups stay on the same computer. Copy them to a USB stick once a week.

## Installation

Somebody at ease with a terminal, ideally the school's IT teacher, installs it once. After that, everybody only uses a
browser.

**You need:** your existing library PC that is on while the library is open (Pardus 23/25, Debian 12 or Windows), the
internet during installation, a printer and a USB barcode reader.

### Pardus 23 / 25 and Debian 12

1. [Install Docker](docs/lan-deployment.md#1-prerequisites-pardus-23--debian-12) (if external Docker repos return 503 or SSL errors on a MEB school network, use `sudo apt install -y docker.io docker-compose`).
2. Download and install FARABİ:

   ```bash
   sudo apt-get install -y git
   git clone https://github.com/order-afk/farabi.git
   cd farabi
   bash scripts/ops/setup-pardus.sh
   ```

3. Enter your school and its first administrator. The command asks its questions in Turkish:

   ```bash
   docker compose -f docker-compose.lan.yml --env-file .env.lan exec farabi-api ./node_modules/.bin/tsx src/cli/create-school-admin.ts
   ```

4. Open the address that the installer printed at the end in a browser: `http://<SERVER_IP>:8080`

Add a second administrator first, so that the school keeps access when one of them leaves. Importing lists, printing cards
and daily use are explained step by step in the [handover and operations guide](docs/devir-kilavuzu.md) (in Turkish).

### Windows

Runs with Docker Desktop and WSL2 (Ubuntu). The commands are the same, with a few more steps for the network:
[Windows installation](docs/devir-kilavuzu.md#b-windows-docker-desktop--wsl2) (in Turkish).

### Updating

On Pardus you can update in one click from the **FARABİ Güncelle** desktop shortcut ([one-page Update Guide](docs/guncelleme-rehberi.md), in Turkish). From a terminal you can run `bash scripts/ops/update-pardus.sh` or run `git pull` followed by the installation command. The script takes a backup first; if the update fails, the old version starts again.

## Questions

**Does it cost anything?**<br>
No. There is no subscription, no advertising and no paid edition.

**Does it need the internet?**<br>
For installation, for updates and while it looks for book covers. Lending, returning and finding a shelf work on the school
network without it.

**What does it store about students?**<br>
First and last name, school number, class and section, and what they do in the library. A student list with any other column,
such as a national ID or phone number, is refused.

**What if a student loses the card?**<br>
It is cancelled or printed again. The barcode and the code of the old card stop working at once.

**What if an administrator forgets the password?**<br>
Another administrator resets it. If none can sign in any more, [one command](docs/lan-deployment.md#when-no-administrator-can-sign-in)
on the server does.

**Can I try it with sample data first?**<br>
Yes, add `--with-demo-seed` to the installation command. Do not use it on a server that will hold a school's real data.

## Privacy and security

- All records stay on the server at the school. While it looks for covers, only the ISBN, or the title and author, is sent
  out.
- The shelf locator, which needs no sign-in, shows no personal data. The school administrator can turn it off altogether.
- Card codes and passwords are not stored in readable form. After repeated failed sign-ins there is a waiting time.
- FARABİ is made for the school network only. Do not expose the server to the internet.

<details>
<summary><b>Technical details</b></summary>

<br>

- Card codes are stored as salted `scrypt` hashes and passwords as Argon2id hashes. Refresh cookies are `HttpOnly` and rotate
  on every use.
- The data of each school is separated by `school_id`, which PostgreSQL constraints enforce as well.
- Students and copies with a history are never deleted, only deactivated (`is_active = false` / `deleted_at`).
- The Content-Security-Policy allows FARABİ's own files only. Logs hold no personal data.
- Only port `8080` (and `8443` with HTTPS) is open to the school network; the database and the API cannot be reached.

</details>

## Help and contributing

- **For daily use,** look in the [guide](docs/devir-kilavuzu.md) first (in Turkish). It has the work of the library step by step and
  [common problems](docs/devir-kilavuzu.md#26-sık-yaşanan-sorunlar-belirti--çözüm) with their solutions.
- **For a bug or an idea,** [open an issue on GitHub](https://github.com/order-afk/farabi/issues/new) (needs a free account).
  Everybody can read issues: do not add a student's name, a school number, or a screenshot that shows them.
- **Before contributing code,** read the rules in [AGENTS.md](AGENTS.md).

## Development

A modular monolith in one repository, without microservices, Redis or Kafka. The server stack is capped at about 1.3 GB of
memory in total.

| Directory | Contents |
|---|---|
| `apps/farabi-api` | Fastify, TypeScript, Drizzle ORM, PostgreSQL 16, Zod; PDF and Excel output |
| `apps/farabi-web` | React, Vite, Tailwind CSS; no external fonts, CDN or continuous animations |
| `packages/farabi-shared` | Shared schemas, barcode and ISBN rules |
| `database` | Ordered SQL migrations (`0000`–`0017`) and synthetic sample data |
| `scripts/ops` | Installation, backup, restore and HTTPS scripts |

Requires Node.js 22 or later, pnpm 9.15 or later and Docker Compose:

```bash
pnpm install --frozen-lockfile
pnpm db:up
pnpm lint && pnpm typecheck
pnpm --filter @farabi/shared test
```

Start the API and the web server in separate terminals: `pnpm dev:api` and `pnpm dev:web`.

The pictures on this page come from the app itself, with synthetic data only. To renew them after a change to the interface:

```bash
pnpm db:up
pnpm run screenshots:readme
```

**Documents**

- [Handover and operations guide](docs/devir-kilavuzu.md): for librarians and IT teachers (in Turkish)
- [One-page update guide](docs/guncelleme-rehberi.md): printable checklist for the library PC (in Turkish)
- [Installation on the school network](docs/lan-deployment.md): server, backups and HTTPS in detail
- [Release notes](CHANGELOG.md)
- [AGENTS.md](AGENTS.md): architecture rules and contribution principles

## Legal notice and license

FARABİ is an independent project and not official software of the Turkish Ministry of National Education. Processing student
data in line with data protection law (KVKK) is the responsibility of the institution that installs and uses it.

Distributed under the [GNU Affero General Public License v3](LICENSE): you may use, change and share it. If you let others use
a modified version, you have to offer them its source code. There is no warranty.
