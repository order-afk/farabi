import type { Browser } from "@playwright/test";
import {
  COVER_INK,
  COVER_PALETTES,
  COVER_PAPER,
  COVER_PATTERNS,
} from "../apps/farabi-web/src/lib/generated-cover";
import { encodeCode128 } from "../packages/farabi-shared/src/code128";

/**
 * The two drawings at the top of the README, for readers who have never heard of FARABİ:
 *
 * - hero:  a shelf with one book missing, and the shelf locator's own card saying where it is
 * - steps: lending a book in three pictures (card, book, due date)
 *
 * The books use the colours and patterns of the covers that the app generates. Everything that looks
 * like a screen is a capture of the running app, passed in by capture-readme-screenshots.ts. The
 * drawings carry no words of their own, so README.md and README.en.md share them.
 */

const WALL = "#0b525b";
const WALL_DEEP = "#083e45";
const BOARD = "#e9d8b8";
const BOARD_EDGE = "#c9b088";
const GOLD = "#f4c46a";
const INK = COVER_INK.title;

/** The FARABİ mark on a 24 x 24 grid. Same shapes as FarabiMarkIcon in the web app. */
export function farabiMark(books: string, sought: string): string {
  return `<g fill="${books}">
    <rect x="2.5" y="2" width="5.5" height="20" rx=".6"/>
    <rect x="9.2" y="2" width="3.2" height="8" rx=".6"/>
    <rect x="13.6" y="2" width="1.6" height="8" rx=".6"/>
    <rect x="16.4" y="2" width="5.1" height="8" rx=".6"/>
    <rect x="9.2" y="11.4" width="3.2" height="7.4" rx=".6"/>
    <rect x="15.5" y="11.4" width="3.4" height="7.4" rx=".6" transform="rotate(-20 15.5 18.8)" fill="${sought}"/>
  </g>`;
}

interface Spine {
  readonly width: number;
  readonly height: number;
  readonly palette: number;
  readonly pattern: string;
  /** On a white band, as on the covers. Books without a title show only their pattern. */
  readonly title?: string;
}

const GAP = "gap";
type ShelfItem = Spine | typeof GAP;

const book = (
  width: number,
  height: number,
  palette: number,
  pattern: string,
  title?: string,
): Spine => ({ width, height, palette, pattern, title });

/** Works in the public domain, and Fârâbî's own "Erdemli Şehir". */
const UPPER_SHELF: readonly ShelfItem[] = [
  book(40, 188, 5, "rings"),
  book(26, 170, 9, "steps", "Falaka"),
  book(32, 196, 10, "sun", "Kutadgu Bilig"),
  book(34, 178, 0, "stripes", "Safahat"),
  book(24, 160, 6, "chevrons"),
  book(42, 192, 7, "half-circles", "Sefiller"),
  book(30, 170, 3, "triangles", "Eylül"),
  book(22, 184, 9, "bars"),
  book(38, 200, 11, "quarter-circles", "Seyahatname"),
  book(28, 166, 5, "sun", "Zehra"),
  book(36, 186, 4, "diamonds", "Suç ve Ceza"),
  GAP,
  book(32, 174, 6, "steps", "Mai ve Siyah"),
  book(24, 192, 2, "arcs"),
  book(40, 182, 8, "rings", "Yunus Emre"),
  book(26, 164, 5, "stripes", "Hamlet"),
  book(36, 198, 0, "frames", "Erdemli Şehir"),
  book(22, 172, 10, "chevrons"),
  book(34, 188, 7, "triangles", "Don Kişot"),
  book(30, 168, 9, "half-circles", "Şermin"),
  book(40, 194, 3, "quarter-circles", "Vadideki Zambak"),
  book(24, 178, 11, "bars"),
  book(36, 186, 8, "diamonds", "Gülistan"),
  book(28, 168, 2, "steps"),
  book(40, 192, 0, "arcs"),
];

const LOWER_SHELF: readonly ShelfItem[] = [
  book(36, 180, 8, "quarter-circles"),
  book(30, 196, 4, "bars", "Leylâ ile Mecnun"),
  book(38, 190, 9, "arcs", "İntibah"),
  book(26, 172, 2, "diamonds"),
  book(34, 184, 10, "steps", "Kaşağı"),
  book(30, 200, 6, "rings", "Moby Dick"),
  book(42, 178, 3, "sun", "Divan"),
  book(24, 168, 7, "stripes"),
  book(36, 192, 11, "triangles", "Faust"),
  book(32, 176, 0, "half-circles"),
  book(38, 186, 5, "chevrons"),
  book(28, 170, 9, "bars"),
  book(40, 196, 4, "frames"),
  book(26, 180, 10, "diamonds"),
  book(34, 172, 7, "arcs"),
  book(30, 190, 8, "steps"),
  book(36, 178, 6, "sun", "Sergüzeşt"),
  book(24, 186, 2, "stripes"),
  book(38, 170, 10, "quarter-circles", "Bostan"),
  book(32, 194, 0, "rings", "Mesnevi"),
  book(28, 176, 3, "chevrons"),
  book(40, 188, 5, "triangles", "Cyrano"),
  book(34, 200, 11, "half-circles"),
  book(30, 178, 7, "frames"),
];

const GAP_WIDTH = 46;
const GAP_HEIGHT = 184;
const BOOK_SPACING = 2.5;

function drawSpine(spine: Spine, x: number, base: number, id: string): string {
  const palette = COVER_PALETTES[spine.palette]!;
  const pattern = COVER_PATTERNS.find((p) => p.name === spine.pattern)!;
  const y = base - spine.height;
  const { width, height } = spine;
  const scale = Math.max(width / 90, 0.38);
  const paint = pattern.lineWidth
    ? `fill="none" stroke="${palette.accent}" stroke-width="${pattern.lineWidth}"`
    : `fill="${palette.accent}"`;
  // The art fills the foot of the spine; books without a title carry it at the top as well.
  const art = (top: number, artHeight: number, part: string) => `
    <clipPath id="${id}${part}"><rect x="${x}" y="${top}" width="${width}" height="${artHeight}"/></clipPath>
    <g clip-path="url(#${id}${part})"><path transform="translate(${x} ${top}) scale(${scale})" d="${pattern.path}" ${paint}/></g>`;
  const artHeight = Math.min(189 * scale, height * 0.32);
  const foot = art(base - 12 - artHeight, artHeight, "a");

  let label: string;
  if (spine.title) {
    const bandTop = y + 14;
    const bandHeight = height - 14 - artHeight - 24;
    const fontSize = Math.min(15, width * 0.46, (bandHeight - 10) / (spine.title.length * 0.6));
    label = `<rect x="${x}" y="${bandTop}" width="${width}" height="${bandHeight}" fill="${COVER_PAPER}"/>
      <text transform="translate(${x + width / 2} ${bandTop + bandHeight / 2}) rotate(-90)" text-anchor="middle"
        dominant-baseline="central" font-size="${fontSize.toFixed(1)}" font-weight="700" fill="${INK}">${spine.title}</text>`;
  } else {
    label = art(y + 14, height * 0.2, "b");
  }
  return `<g><rect x="${x}" y="${y}" width="${width}" height="${height}" rx="2.5" fill="${palette.primary}"/>${foot}${label}
    <rect x="${x}" y="${y}" width="3" height="${height}" rx="1.5" fill="#fff" opacity=".16"/></g>`;
}

function shelfWidth(items: readonly ShelfItem[]): number {
  return items.reduce(
    (sum, item) => sum + (item === GAP ? GAP_WIDTH : item.width) + BOOK_SPACING,
    -BOOK_SPACING,
  );
}

function drawShelf(
  items: readonly ShelfItem[],
  startX: number,
  base: number,
  id: string,
): { svg: string; gapCenter: number | null } {
  let x = startX;
  let gapCenter: number | null = null;
  const parts = items.map((item, index) => {
    const width = item === GAP ? GAP_WIDTH : item.width;
    const left = x;
    x += width + BOOK_SPACING;
    if (item === GAP) {
      gapCenter = left + width / 2;
      return `<rect x="${left + 4}" y="${base - GAP_HEIGHT}" width="${width - 8}" height="${GAP_HEIGHT - 2}" rx="4"
        fill="${WALL_DEEP}" stroke="${GOLD}" stroke-width="2.5" stroke-dasharray="7 6"/>`;
    }
    return drawSpine(item, left, base, `${id}${index}`);
  });
  return { svg: parts.join(""), gapCenter };
}

const board = (y: number, width: number) =>
  `<rect x="0" y="${y}" width="${width}" height="11" fill="${BOARD}"/><rect x="0" y="${y + 11}" width="${width}" height="4" fill="${BOARD_EDGE}"/>
   <rect x="0" y="${y + 15}" width="${width}" height="10" fill="#000" opacity=".14"/>`;

const page = (width: number, height: number, body: string) => `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: ${width}px; height: ${height}px; background: transparent; }
  body { font-family: Inter, "Segoe UI", Roboto, "DejaVu Sans", sans-serif; }
  .art { position: relative; width: ${width}px; height: ${height}px; border-radius: 14px; overflow: hidden; background: ${WALL}; }
  svg { position: absolute; inset: 0; }
  .shot { position: absolute; display: block; border-radius: 10px; box-shadow: 0 0 0 5px ${WALL}, 0 14px 30px rgba(0,0,0,.38); }
</style></head><body><div class="art">${body}</div></body></html>`;

const dataUrl = (png: Buffer) => `data:image/png;base64,${png.toString("base64")}`;

export const HERO_SIZE = { width: 840, height: 520 } as const;

export function heroHtml(locatorCard: Buffer): string {
  const { width, height } = HERO_SIZE;
  const upperBase = 232;
  const lowerBase = 474;
  const upper = drawShelf(UPPER_SHELF, (width - shelfWidth(UPPER_SHELF)) / 2, upperBase, "u");
  const lower = drawShelf(LOWER_SHELF, (width - shelfWidth(LOWER_SHELF)) / 2, lowerBase, "l");
  const cardWidth = 452;
  const cardLeft = (width - cardWidth) / 2;
  const cardTop = 278;
  const gapX = upper.gapCenter ?? width / 2;
  return page(
    width,
    height,
    `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      ${upper.svg}${board(upperBase, width)}
      ${lower.svg}${board(lowerBase, width)}
    </svg>
    <img class="shot" src="${dataUrl(locatorCard)}" width="${cardWidth}" style="left:${cardLeft}px;top:${cardTop}px" alt="">
    <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <path d="M${gapX} ${upperBase - 40}V${cardTop - 6}" stroke="${GOLD}" stroke-width="3" fill="none"/>
      <circle cx="${gapX}" cy="${upperBase - 46}" r="6.5" fill="${GOLD}"/>
      <path d="M${gapX - 10} ${cardTop - 12}h20l-10 13z" fill="${GOLD}"/>
    </svg>`,
  );
}

function barcode(value: string, x: number, y: number, width: number, height: number): string {
  const code = encodeCode128(value);
  const unit = width / code.totalModules;
  return code.bars
    .map((b) => `<rect x="${x + b.x * unit}" y="${y}" width="${b.width * unit}" height="${height}"/>`)
    .join("");
}

/** A handheld barcode reader seen from above. Its window is centred on (0, 0) and faces up. */
const READER = `
  <path d="M-19 30h38l7 110h-52z" fill="#14212a"/>
  <path d="M-42 8a8 8 0 0 1 8-8h68a8 8 0 0 1 8 8v26a22 22 0 0 1-22 22h-40a22 22 0 0 1-22-22z" fill="#22343f"/>
  <rect x="-35" y="0" width="70" height="8" rx="3" fill="#ff5a3c"/>
  <rect x="-9" y="30" width="18" height="9" rx="4.5" fill="${GOLD}"/>`;

/** The light of the reader: a line across all bars of a barcode, `reach` above the window. */
const beam = (reach: number, halfWidth: number) =>
  `<path d="M-31 0L${-halfWidth} ${-reach}H${halfWidth}L31 0z" fill="#ff5a3c" opacity=".24"/>
   <path d="M${-halfWidth} ${-reach}H${halfWidth}" stroke="#ff2d12" stroke-width="3.5" stroke-linecap="round"/>`;

const numeral = (n: number, x: number, y: number) =>
  `<circle cx="${x}" cy="${y}" r="21" fill="${GOLD}"/><text x="${x}" y="${y + 1}" text-anchor="middle" dominant-baseline="central" font-size="24" font-weight="800" fill="${INK}">${n}</text>`;

export const STEPS_SIZE = { width: 840, height: 320 } as const;

/** 1. the student's card is scanned, 2. the label of the book, 3. the loan with its due date. */
export function stepsHtml(cover: Buffer, loanCard: Buffer): string {
  const { width, height } = STEPS_SIZE;
  const layer = (body: string) =>
    `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
  return page(
    width,
    height,
    `${layer(`
      <path d="M280 36v248M560 36v248" stroke="#fff" stroke-opacity=".18" stroke-width="2"/>
      ${numeral(1, 42, 46)}${numeral(2, 322, 46)}${numeral(3, 602, 46)}
      <g transform="translate(46 78)">
        <rect width="204" height="128" rx="9" fill="#fff"/>
        <path d="M0 28V9a9 9 0 0 1 9-9h186a9 9 0 0 1 9 9v19z" fill="#1b4f8f"/>
        <rect x="13" y="11" width="92" height="7" rx="3.5" fill="#fff" opacity=".85"/>
        <rect x="13" y="38" width="108" height="8" rx="4" fill="${INK}"/>
        <rect x="13" y="52" width="68" height="6" rx="3" fill="#8b95a3"/>
        <g fill="#000">${barcode("STD431654114492", 15, 70, 174, 46)}</g>
      </g>
      <g transform="translate(148 236)">${beam(66, 95)}${READER}</g>`)}
    <img src="${dataUrl(cover)}" width="128" style="position:absolute;left:366px;top:34px;border-radius:2px 6px 6px 2px;box-shadow:0 0 0 2px #fffdf8,0 10px 22px rgba(0,0,0,.35)" alt="">
    ${layer(`
      <g transform="translate(372 170)">
        <rect width="116" height="54" rx="3" fill="#fff"/>
        <g fill="#000">${barcode("FRB-000006", 8, 7, 100, 40)}</g>
      </g>
      <g transform="translate(430 256)">${beam(59, 58)}${READER}</g>`)}
    <img class="shot" src="${dataUrl(loanCard)}" width="232" style="left:588px;top:88px;box-shadow:0 12px 26px rgba(0,0,0,.38)" alt="">`,
  );
}

export async function renderArtwork(
  browser: Browser,
  html: string,
  size: { readonly width: number; readonly height: number },
  outputPath: string,
): Promise<void> {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 2 });
  const artPage = await context.newPage();
  await artPage.setContent(html, { waitUntil: "load" });
  await artPage.evaluate(() => document.fonts.ready);
  await artPage.screenshot({ path: outputPath, type: "png", omitBackground: true, animations: "disabled" });
  await context.close();
}
