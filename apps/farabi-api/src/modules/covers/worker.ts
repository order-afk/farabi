import { setTimeout as delay } from "node:timers/promises";
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import type { FastifyBaseLogger } from "fastify";
import { toIsbn13, type CoverBackfillPauseReason } from "@farabi/shared";
import {
  catalogRecords,
  coverBackfillJobs,
  schoolMaterials,
  type FarabiDatabase,
} from "../../db/index";
import type { BookMetadataClient, CoverResult } from "../book-metadata/client";
import { writeAuditLog } from "../inventory-helpers";
import { eligibleForBackfill } from "./backfill-service";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

export interface CoverWorkerTiming {
  /**
   * Between the starts of two books, however many are looked for at once. Open Library allows one
   * request per second, and each book takes one; its images are not limited.
   */
  betweenBooksMs: number;
  /** After the first, second, … time in a row that a source did not answer or refused. */
  backoffMs: readonly number[];
  /** When a new title is looked for again if the sources do not answer. */
  retryMs: readonly number[];
}

const DEFAULT_TIMING: CoverWorkerTiming = {
  betweenBooksMs: SECOND,
  backoffMs: [30 * SECOND, 2 * MINUTE],
  retryMs: [10 * MINUTE, HOUR, 6 * HOUR, 24 * HOUR, 72 * HOUR],
};

const STOP_MS = 5 * SECOND;

/** Without anything to do, the worker still looks around from time to time. */
const IDLE_MS = 10 * MINUTE;

export interface CoverWorkerOptions {
  timing?: Partial<CoverWorkerTiming>;
  /** Works for these schools only. Tests that share a database need it. */
  onlySchoolIds?: string[];
}

export interface CoverWorker {
  start(): void;
  /** Resolves when the books in progress are finished, or after five seconds. */
  stop(): Promise<void>;
  /** There is something new to do. */
  wake(): void;
  /** Someone asked for it just now: does not wait for the sources to recover either. */
  retryNow(): void;
}

type Job = typeof coverBackfillJobs.$inferSelect;
type Outcome = "matched" | "skipped" | "failed";

interface CoverWorkerDeps {
  db: FarabiDatabase;
  bookMetadata: BookMetadataClient;
  log: FastifyBaseLogger;
  /** How many books to look for at once, as long as the sources answer. */
  concurrency: number;
}

const TITLE_FIELDS = {
  id: schoolMaterials.id,
  schoolId: schoolMaterials.schoolId,
  attempts: schoolMaterials.coverAttempts,
  isbn: catalogRecords.isbn,
  title: catalogRecords.title,
  author: catalogRecords.author,
  publisher: catalogRecords.publisher,
  language: catalogRecords.language,
  materialType: catalogRecords.materialType,
};

/**
 * Looks for covers online, a few books at a time for the whole server: titles added with an ISBN, and
 * the titles of the backfill jobs. What is left to do is in the database, so a restart loses nothing.
 *
 * One loop chooses the books, so no two searches ever take the same one.
 */
export function createCoverWorker(
  { db, bookMetadata, log, concurrency }: CoverWorkerDeps,
  { timing: timingOverrides, onlySchoolIds }: CoverWorkerOptions = {},
): CoverWorker {
  const timing = { ...DEFAULT_TIMING, ...timingOverrides };
  let running: Promise<void> | undefined;
  let stopping = false;
  /** Something happened since the loop last looked for work. */
  let rang = false;
  let endRest: (() => void) | undefined;
  /** New titles and jobs take turns, so that a large import does not hold up a job. */
  let jobsTurn = false;
  /** By the id of the title. */
  const inProgress = new Map<string, { jobId: string | undefined; done: Promise<void> }>();

  // Moments of performance.now(), which does not jump when the server's clock is set.
  let nextStartAt = 0;
  let quietUntil = 0;
  /** The sources answered last time. Until they do, one book at a time finds out whether they do. */
  let answering = false;
  let missesInARow = 0;
  /** Grows with each miss. A book that started before the last one says nothing about the time after. */
  let round = 0;
  /** Per job, the titles that failed since the sources last answered. */
  const missed = new Map<string, string[]>();

  /** Makes the loop look again for what there is to do. */
  function ring(): void {
    rang = true;
    endRest?.();
  }

  function rest(ms: number): Promise<void> {
    if (rang) return Promise.resolve();
    return new Promise((done) => {
      const finish = () => {
        clearTimeout(timer);
        endRest = undefined;
        done();
      };
      const timer = setTimeout(finish, ms);
      endRest = finish;
    });
  }

  function restAfterError(err: unknown): void {
    // Without the title, and the image is not in the message either.
    log.error({ code: (err as { code?: unknown }).code }, "Cover search failed");
    quietUntil = performance.now() + MINUTE;
  }

  const inScope = (column: typeof schoolMaterials.schoolId | typeof coverBackfillJobs.schoolId) =>
    onlySchoolIds ? inArray(column, onlySchoolIds) : undefined;
  const notInProgress = () => notInArray(schoolMaterials.id, [...inProgress.keys()]);

  /** Only titles with an ISBN: looking for the others by title and author is left to the jobs. */
  async function nextNewTitle() {
    const [title] = await db
      .select(TITLE_FIELDS)
      .from(schoolMaterials)
      .innerJoin(catalogRecords, eq(catalogRecords.id, schoolMaterials.catalogRecordId))
      .where(
        and(
          lte(schoolMaterials.coverNextAttemptAt, sql`now()`),
          isNull(schoolMaterials.deletedAt),
          isNull(schoolMaterials.coverVersion),
          inArray(schoolMaterials.coverStatus, ["pending", "failed"]),
          isNotNull(catalogRecords.isbn),
          notInProgress(),
          inScope(schoolMaterials.schoolId),
        ),
      )
      .orderBy(asc(schoolMaterials.coverNextAttemptAt))
      .limit(1);
    return title;
  }
  type Title = NonNullable<Awaited<ReturnType<typeof nextNewTitle>>>;

  function runningJobs(): Promise<Job[]> {
    return (
      db
        .select()
        .from(coverBackfillJobs)
        .where(and(eq(coverBackfillJobs.status, "running"), inScope(coverBackfillJobs.schoolId)))
        // The schools take turns.
        .orderBy(asc(coverBackfillJobs.updatedAt))
    );
  }

  /** A title counts as dealt with if it was looked for since the job was started. */
  async function nextTitleOf(job: Job): Promise<Title | undefined> {
    const [title] = await db
      .select(TITLE_FIELDS)
      .from(schoolMaterials)
      .innerJoin(catalogRecords, eq(catalogRecords.id, schoolMaterials.catalogRecordId))
      .where(
        and(
          eligibleForBackfill(job.schoolId),
          or(
            isNull(schoolMaterials.coverLastAttemptedAt),
            lt(schoolMaterials.coverLastAttemptedAt, job.createdAt),
          ),
          notInProgress(),
        ),
      )
      // Those with an ISBN first: most covers are found among them.
      .orderBy(sql`${catalogRecords.isbn} IS NULL`, asc(schoolMaterials.id))
      .limit(1);
    return title;
  }

  interface Book {
    title: Title;
    job?: Job;
  }

  async function nextNewBook(): Promise<Book | undefined> {
    const title = await nextNewTitle();
    return title && { title };
  }

  async function nextBookOfJobs(): Promise<Book | undefined> {
    for (const job of await runningJobs()) {
      // Before the query: a book that ends during it may have to be looked for again.
      const busy = [...inProgress.values()].some(({ jobId }) => jobId === job.id);
      const title = await nextTitleOf(job);
      if (title) return { title, job };
      if (!busy) await finishJob(job);
    }
    return undefined;
  }

  async function nextBook(): Promise<Book | undefined> {
    for (const fromJobs of [jobsTurn, !jobsTurn]) {
      const book = await (fromJobs ? nextBookOfJobs() : nextNewBook());
      if (book) {
        jobsTurn = !fromJobs;
        return book;
      }
    }
    return undefined;
  }

  function lookFor(title: Title): Promise<CoverResult> {
    const isbn13 = title.isbn && toIsbn13(title.isbn);
    if (isbn13) {
      return bookMetadata.fetchCover(isbn13);
    }
    // Films and magazines share their titles with books.
    const isBook = !["audiovisual", "periodical"].includes(title.materialType);
    if (!isBook || !title.author) {
      return Promise.resolve({ status: "not_found" });
    }
    return bookMetadata.findCover({ ...title, author: title.author });
  }

  /**
   * Stores what was found out, unless staff changed the title or its cover in the meantime. Returns
   * how it was counted; a book whose title, author or ISBN changed is not, and is looked for again.
   */
  async function record(
    { title, job }: Book,
    result: CoverResult,
  ): Promise<Outcome | undefined> {
    return db.transaction(async (tx) => {
      const [current] = await tx
        .select({ ...TITLE_FIELDS, coverStatus: schoolMaterials.coverStatus })
        .from(schoolMaterials)
        .innerJoin(catalogRecords, eq(catalogRecords.id, schoolMaterials.catalogRecordId))
        .where(
          and(
            eq(schoolMaterials.schoolId, title.schoolId),
            eq(schoolMaterials.id, title.id),
            isNull(schoolMaterials.deletedAt),
            isNull(schoolMaterials.coverVersion),
          ),
        )
        .for("update", { of: schoolMaterials });
      const wanted = current && current.coverStatus !== "manual" ? current : undefined;
      if (
        wanted &&
        (wanted.isbn !== title.isbn ||
          wanted.title !== title.title ||
          wanted.author !== title.author)
      ) {
        return undefined;
      }

      const outcome: Outcome =
        result.status === "found"
          ? "matched"
          : result.status === "not_found"
            ? "skipped"
            : "failed";
      if (wanted) {
        const retryMs =
          result.status === "unavailable" && !job
            ? timing.retryMs[wanted.attempts]
            : undefined;
        await tx
          .update(schoolMaterials)
          .set({
            ...(result.status === "found"
              ? {
                  coverDataUrl: result.image.dataUrl,
                  coverStatus: "fetched" as const,
                  coverSource: result.source,
                }
              : {
                  coverStatus:
                    result.status === "not_found"
                      ? ("not_found" as const)
                      : ("failed" as const),
                }),
            // The column is a smallint.
            coverAttempts: Math.min(wanted.attempts + 1, 1000),
            // Not before the start of the job, even if the server's clock was set back since.
            coverLastAttemptedAt: job ? sql`greatest(now(), ${job.createdAt})` : sql`now()`,
            coverNextAttemptAt:
              retryMs === undefined ? null : new Date(Date.now() + retryMs),
          })
          .where(
            and(
              eq(schoolMaterials.schoolId, title.schoolId),
              eq(schoolMaterials.id, title.id),
            ),
          );
      }
      const counted: Outcome =
        outcome === "matched" && !wanted ? "skipped" : outcome;
      if (job) {
        // Also if it was paused or cancelled in the meantime: this book is done.
        await tx
          .update(coverBackfillJobs)
          .set({
            [counted]: sql`${coverBackfillJobs[counted]} + 1`,
            updatedAt: sql`clock_timestamp()`,
          })
          .where(
            and(
              eq(coverBackfillJobs.schoolId, job.schoolId),
              eq(coverBackfillJobs.id, job.id),
            ),
          );
      }
      return counted;
    });
  }

  async function finishJob(job: Job): Promise<void> {
    await db.transaction(async (tx) => {
      const [finished] = await tx
        .update(coverBackfillJobs)
        .set({
          status: "completed",
          updatedAt: sql`clock_timestamp()`,
          finishedAt: sql`now()`,
        })
        .where(
          and(
            eq(coverBackfillJobs.schoolId, job.schoolId),
            eq(coverBackfillJobs.id, job.id),
            eq(coverBackfillJobs.status, "running"),
          ),
        )
        .returning();
      if (!finished) return;
      await writeAuditLog(tx, {
        schoolId: job.schoolId,
        actorUserId: null,
        action: "COVER_BACKFILL_COMPLETED",
        entityType: "cover_backfill_job",
        entityId: job.id,
        metadataJson: {
          matched: finished.matched,
          skipped: finished.skipped,
          failed: finished.failed,
        },
      });
    });
  }

  /** Pauses the job, and gives it back the titles for which nobody answered. */
  async function pauseJob(job: Job, reason: CoverBackfillPauseReason): Promise<void> {
    await db.transaction(async (tx) => {
      const again = await tx
        .update(schoolMaterials)
        .set({ coverLastAttemptedAt: null })
        .where(
          and(
            eq(schoolMaterials.schoolId, job.schoolId),
            inArray(schoolMaterials.id, missed.get(job.id) ?? []),
            eq(schoolMaterials.coverStatus, "failed"),
          ),
        )
        .returning({ id: schoolMaterials.id });
      await tx
        .update(coverBackfillJobs)
        .set({
          status: "paused",
          // Somebody may have paused it in the meantime.
          pauseReason: sql`coalesce(${coverBackfillJobs.pauseReason}, ${reason})`,
          failed: sql`${coverBackfillJobs.failed} - ${again.length}`,
          updatedAt: sql`clock_timestamp()`,
        })
        .where(
          and(
            eq(coverBackfillJobs.schoolId, job.schoolId),
            eq(coverBackfillJobs.id, job.id),
            inArray(coverBackfillJobs.status, ["running", "paused"]),
          ),
        );
    });
    missed.delete(job.id);
    log.warn({ reason }, "Cover backfill paused: the sources do not answer");
  }

  /** Adapts to how the sources react. Returns whether they have not answered for too long. */
  function heed(result: CoverResult, startedIn: number): boolean {
    // Books that are refused together are one miss, and one that got through just before is no answer.
    if (startedIn !== round) return false;
    if (result.status !== "unavailable") {
      answering = !(result.status === "found" && result.refusing);
      missesInARow = 0;
      missed.clear();
      return false;
    }
    answering = false;
    round += 1;
    missesInARow += 1;
    quietUntil =
      performance.now() +
      (timing.backoffMs[Math.min(missesInARow, timing.backoffMs.length) - 1] ?? 0);
    return missesInARow > timing.backoffMs.length;
  }

  async function lookForAndRecord(book: Book): Promise<void> {
    const startedIn = round;
    const result = await lookFor(book.title);
    // At once, so that no other book starts while this one is being stored.
    const giveUp = heed(result, startedIn);
    const counted = await record(book, result);
    if (!book.job || result.status !== "unavailable") return;
    if (counted) {
      missed.set(book.job.id, [...(missed.get(book.job.id) ?? []), book.title.id]);
    }
    if (giveUp) await pauseJob(book.job, result.reason);
  }

  /** Starts the next book if it is time for one. Returns how long to rest unless something rings. */
  async function step(): Promise<number> {
    if (inProgress.size >= (answering ? concurrency : 1)) return IDLE_MS;
    const early = Math.max(nextStartAt, quietUntil) - performance.now();
    if (early > 0) return early;

    const before = round;
    const book = await nextBook();
    if (!book) return IDLE_MS;
    // The server is stopping, or a source refused another book in the meantime.
    if (stopping || round !== before) return 0;

    nextStartAt = performance.now() + timing.betweenBooksMs;
    inProgress.set(book.title.id, {
      jobId: book.job?.id,
      done: lookForAndRecord(book)
        .catch(restAfterError)
        .finally(() => {
          inProgress.delete(book.title.id);
          ring();
        }),
    });
    return 0;
  }

  async function run(): Promise<void> {
    while (!stopping) {
      rang = false;
      try {
        const wait = await step();
        if (wait > 0) await rest(wait);
      } catch (err) {
        restAfterError(err);
      }
    }
    await Promise.all([...inProgress.values()].map(({ done }) => done));
  }

  return {
    start() {
      // Without the internet there is nothing to do; what is queued stays queued.
      if (bookMetadata.online) running ??= run();
    },
    async stop() {
      stopping = true;
      ring();
      // A source may take long to answer; Docker gives the server ten seconds to stop.
      await Promise.race([running, delay(STOP_MS, undefined, { ref: false })]);
    },
    wake: ring,
    retryNow() {
      missesInARow = 0;
      quietUntil = 0;
      ring();
    },
  };
}
