import { toIsbn13, type MebImportMode } from "@farabi/shared";

/** What an Excel row and a title in the catalog have in common. */
interface TitleDetails {
  isbn?: string | null;
  title: string;
  author?: string | null;
  publisher?: string | null;
  publicationYear?: number | null;
}

export interface SchoolTitle extends TitleDetails {
  schoolMaterialId: string;
  catalogRecordId: string;
}

type FillableDetails = Pick<
  SchoolTitle,
  "isbn" | "author" | "publisher" | "publicationYear"
>;

function normalizeText(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFC")
    .trim()
    .toLocaleLowerCase("tr-TR")
    .replace(/\s+/g, " ");
}

const workKey = ({ title, author }: Pick<TitleDetails, "title" | "author">) =>
  `${normalizeText(title)}\u0000${normalizeText(author)}`;

const isbnKey = (isbn: string | null | undefined) =>
  isbn ? (toIsbn13(isbn) ?? isbn.trim()) : "";

/** 1: the same, -1: different, 0: at least one is unknown. */
function compare(a: string | number, b: string | number): -1 | 0 | 1 {
  if (a === "" || b === "") return 0;
  return a === b ? 1 : -1;
}

function compareEdition(a: TitleDetails, b: TitleDetails) {
  return {
    publisher: compare(normalizeText(a.publisher), normalizeText(b.publisher)),
    year: compare(a.publicationYear ?? "", b.publicationYear ?? ""),
  };
}

/** The first of those that agree best with the row on publisher and year. */
function closest(titles: SchoolTitle[], row: TitleDetails): SchoolTitle | undefined {
  let best: SchoolTitle | undefined;
  let bestScore = -Infinity;
  for (const title of titles) {
    const { publisher, year } = compareEdition(title, row);
    const score = 2 * publisher + year;
    if (score > bestScore) {
      best = title;
      bestScore = score;
    }
  }
  return best;
}

/** What the row knows about the title and the catalog does not. */
export function missingDetails(title: SchoolTitle, row: TitleDetails): Partial<FillableDetails> {
  return {
    ...(!title.isbn && row.isbn ? { isbn: row.isbn } : {}),
    ...(!title.author && row.author ? { author: row.author } : {}),
    ...(!title.publisher && row.publisher ? { publisher: row.publisher } : {}),
    ...(title.publicationYear == null && row.publicationYear != null
      ? { publicationYear: row.publicationYear }
      : {}),
  };
}

/** The titles of one school, to find the one that an Excel row means. */
export class SchoolTitles {
  readonly #byWork = new Map<string, SchoolTitle[]>();
  readonly #byIsbn = new Map<string, SchoolTitle[]>();

  constructor(titles: SchoolTitle[]) {
    for (const title of titles) this.add(title);
  }

  add(title: SchoolTitle): void {
    append(this.#byWork, workKey(title), title);
    if (title.isbn) append(this.#byIsbn, isbnKey(title.isbn), title);
  }

  fillIn(title: SchoolTitle, details: Partial<FillableDetails>): void {
    const withoutAuthor = this.#byWork.get(workKey(title));
    Object.assign(title, details);
    if (details.author) {
      withoutAuthor?.splice(withoutAuthor.indexOf(title), 1);
      append(this.#byWork, workKey(title), title);
    }
    if (details.isbn) append(this.#byIsbn, isbnKey(details.isbn), title);
  }

  /** Every title that `find` can return for one of the rows, whatever is filled in on the way. */
  candidatesOf(rows: TitleDetails[]): SchoolTitle[] {
    return rows.flatMap((row) => [
      ...(this.#byWork.get(workKey(row)) ?? []),
      ...(this.#byWork.get(workKey({ title: row.title })) ?? []),
      ...(row.isbn ? (this.#byIsbn.get(isbnKey(row.isbn)) ?? []) : []),
    ]);
  }

  find(row: TitleDetails, mode: MebImportMode): SchoolTitle | undefined {
    let sameWork = this.#byWork.get(workKey(row)) ?? [];
    if (sameWork.length === 0 && mode === "update_metadata_only") {
      // A title that was imported without its author. Not when adding copies: different books can
      // share a name.
      sameWork = this.#byWork.get(workKey({ title: row.title })) ?? [];
    }
    if (row.isbn) {
      const isbn = isbnKey(row.isbn);
      return (
        closest(sameWork.filter((title) => isbnKey(title.isbn) === isbn), row) ??
        closest(sameWork.filter((title) => !title.isbn), row) ??
        // The volumes of a set can share one ISBN, so a copy is not added on its word alone.
        (mode === "update_metadata_only" ? this.#byIsbn.get(isbn)?.[0] : undefined)
      );
    }
    return closest(
      mode === "update_metadata_only"
        ? sameWork
        : // Without an ISBN, another publisher or year means another edition.
          sameWork.filter((title) => {
            const { publisher, year } = compareEdition(title, row);
            return publisher !== -1 && year !== -1;
          }),
      row,
    );
  }
}

function append(map: Map<string, SchoolTitle[]>, key: string, title: SchoolTitle): void {
  const list = map.get(key);
  if (list) list.push(title);
  else map.set(key, [title]);
}
