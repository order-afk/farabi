import { useEffect, useRef, useState, type RefObject } from "react";
import { authorizedFetch } from "../lib/auth-client";
import { getDeweyBadgeInfo } from "../lib/dewey-badge";
import {
  COVER_ART_HEIGHT,
  COVER_ART_WIDTH,
  COVER_INK,
  COVER_PAPER,
  coverDesign,
} from "../lib/generated-cover";

export type BookCoverSize = "xs" | "sm" | "md" | "lg";

interface BookProps {
  /** Decides, with the title and author as a stand-in, what a generated cover looks like. */
  materialId?: string | null;
  title: string;
  author?: string | null;
  /** Shown on an image. */
  deweyCode?: string | null;
  /** Shown on a generated cover. */
  schoolName?: string | null;
  size?: BookCoverSize;
  className?: string;
}

interface BookCoverProps extends BookProps {
  coverUrl?: string | null;
  /** The URL needs no sign-in (kiosk), so the browser can load it by itself. */
  publicCover?: boolean;
}

/** How far below the screen a cover starts loading. */
const LOAD_MARGIN = "200px";

const FALLBACK_SCHOOL_NAME = "FARABİ";

const SIZE_STYLES: Record<
  BookCoverSize,
  {
    box: string;
    width: number;
    height: number;
    band: string;
    title: string;
    author: string;
    school: string;
    stamp: string;
    compact?: boolean;
  }
> = {
  xs: {
    box: "w-10 h-[60px]",
    width: 40,
    height: 60,
    band: "",
    title: "",
    author: "",
    school: "",
    stamp: "",
    compact: true,
  },
  sm: {
    box: "w-14 h-[84px]",
    width: 56,
    height: 84,
    band: "px-1",
    title: "text-[7.5px] leading-[1.12] line-clamp-2",
    author: "text-[6px] leading-[1.2]",
    school: "text-[5.5px] px-1 py-0.5",
    stamp: "text-[8px]",
  },
  md: {
    box: "w-20 h-[120px]",
    width: 80,
    height: 120,
    band: "px-1.5",
    title: "text-[10px] leading-[1.15] line-clamp-2",
    author: "text-[8px] leading-[1.25]",
    school: "text-[7px] px-1.5 py-1",
    stamp: "text-[9px]",
  },
  lg: {
    box: "w-32 h-[192px]",
    width: 128,
    height: 192,
    band: "px-2.5",
    title: "text-[13px] leading-[1.15] line-clamp-3",
    author: "text-[10px] leading-[1.25]",
    school: "text-[9px] px-2 py-1.5",
    stamp: "text-[11px]",
  },
};

/**
 * 2:3 book cover: the title's own cover image, or a generated one (see generated-cover.ts) when it has
 * none, and until the image is there.
 * Decorative companion to visible heading text (aria-hidden="true").
 */
export function BookCover({ coverUrl, publicCover, ...book }: BookCoverProps) {
  return coverUrl ? (
    // The key starts afresh when the cover is replaced.
    <ImageCover
      key={coverUrl}
      {...book}
      coverUrl={coverUrl}
      publicCover={publicCover}
    />
  ) : (
    <GeneratedCover {...book} />
  );
}

/** Loads the image once the cover is about to scroll into view. */
function ImageCover({
  coverUrl,
  publicCover = false,
  ...book
}: BookProps & { coverUrl: string; publicCover?: boolean }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  // loading="lazy" alone is not enough: on a connection it takes for slow, Chromium loads images
  // 2500px or more below the screen, which is a whole page of kiosk results.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const controller = new AbortController();
    let objectUrl: string | null = null;

    // An <img> cannot send the access token, so the image is fetched here. The browser's HTTP cache applies.
    const load = async () => {
      const res = await authorizedFetch(coverUrl, { signal: controller.signal });
      if (!res.ok) return;
      const image = await res.blob();
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(image);
      setSrc(objectUrl);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        if (publicCover) {
          setSrc(coverUrl);
          return;
        }
        // Without the image the generated cover simply stays.
        load().catch(() => undefined);
      },
      { rootMargin: LOAD_MARGIN },
    );
    observer.observe(box);

    return () => {
      observer.disconnect();
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [coverUrl, publicCover]);

  if (!src) {
    return <GeneratedCover {...book} boxRef={boxRef} />;
  }

  const { deweyCode, size = "md", className = "" } = book;
  const dewey = getDeweyBadgeInfo(deweyCode);
  const styles = SIZE_STYLES[size];

  return (
    <div
      aria-hidden="true"
      data-testid="book-cover"
      data-cover-size={size}
      data-has-image="true"
      className={`relative shrink-0 overflow-hidden rounded-l-[2px] rounded-r-[4px] border select-none ${styles.box} ${className}`}
      style={{
        backgroundColor: "var(--farabi-surface-subtle)",
        borderColor: "var(--farabi-border-strong)",
      }}
    >
      {/* Until the image is decoded, so that nothing flashes. */}
      {!loaded && <GeneratedCoverBody {...book} />}
      <img
        src={src}
        alt=""
        width={styles.width}
        height={styles.height}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => {
          setLoaded(false);
          setSrc(null);
        }}
        className="absolute inset-0 h-full w-full object-cover"
        data-testid="book-cover-image"
      />
      {/* Subtle left cloth-bound spine crease */}
      <span
        className={`farabi-cover-spine absolute inset-y-0 left-0 border-r border-black/15 pointer-events-none ${styles.compact ? "w-1" : "w-1.5"}`}
      />
      {loaded && !styles.compact && dewey.label !== "—" && (
        <span
          className={`absolute bottom-1 right-1 rounded-sm px-1 py-0.5 font-mono font-bold tabular-nums leading-none pointer-events-none ${styles.stamp}`}
          style={{
            backgroundColor: "var(--farabi-surface)",
            color: "var(--farabi-text)",
            border: "1px solid var(--farabi-border-strong)",
          }}
        >
          {dewey.label}
        </span>
      )}
    </div>
  );
}

/** Strip, white band and art, in 3, 34 and 63 percent of the height (compact omits micro-text). */
function GeneratedCoverBody({ materialId, title, author, schoolName, size = "md" }: BookProps) {
  const { palette, pattern, mirrored } = coverDesign({ materialId, title, author });
  const styles = SIZE_STYLES[size];
  // The padding keeps line-clamp from cutting the dots off Ö and İ in the first line.
  const clamped = "pt-[0.12em] wrap-anywhere";
  return (
    <div
      className="absolute inset-0 flex flex-col"
      style={{ backgroundColor: palette.primary }}
    >
      {styles.compact ? (
        <div
          className="mt-[5%] h-[20%] shrink-0"
          style={{ backgroundColor: COVER_PAPER }}
        />
      ) : (
        <div
          className={`mt-[4.5%] h-[34%] shrink-0 flex flex-col justify-center gap-px overflow-hidden ${styles.band}`}
          style={{ backgroundColor: COVER_PAPER }}
        >
          <span
            className={`shrink-0 font-bold ${clamped} ${styles.title}`}
            style={{ color: COVER_INK.title }}
          >
            {title}
          </span>
          {author && (
            <span
              className={`shrink-0 truncate ${styles.author}`}
              style={{ color: COVER_INK.author }}
            >
              {author}
            </span>
          )}
        </div>
      )}
      <svg
        viewBox={`0 0 ${COVER_ART_WIDTH} ${COVER_ART_HEIGHT}`}
        preserveAspectRatio="xMidYMid slice"
        className="block w-full min-h-0 flex-1"
        data-cover-pattern={pattern.name}
      >
        <path
          d={pattern.path}
          {...(pattern.lineWidth
            ? { fill: "none", stroke: palette.accent, strokeWidth: pattern.lineWidth }
            : { fill: palette.accent })}
          transform={mirrored ? `matrix(-1 0 0 1 ${COVER_ART_WIDTH} 0)` : undefined}
        />
      </svg>
      {!styles.compact && (
        /* On its own background, whatever shape is behind it. */
        <span
          className={`absolute bottom-0 right-0 max-w-[88%] text-right font-semibold leading-[1.15] ${styles.school}`}
          style={{ backgroundColor: palette.primary, color: COVER_PAPER }}
        >
          <span data-testid="book-cover-school" className={`line-clamp-2 ${clamped}`}>
            {schoolName?.trim() || FALLBACK_SCHOOL_NAME}
          </span>
        </span>
      )}
    </div>
  );
}

function GeneratedCover({
  boxRef,
  ...book
}: BookProps & { boxRef?: RefObject<HTMLDivElement | null> }) {
  const { size = "md", className = "" } = book;
  return (
    <div
      ref={boxRef}
      aria-hidden="true"
      data-testid="book-cover"
      data-cover-size={size}
      data-has-image="false"
      className={`relative shrink-0 overflow-hidden rounded-l-[2px] rounded-r-[4px] border select-none ${SIZE_STYLES[size].box} ${className}`}
      style={{ borderColor: "var(--farabi-border-strong)" }}
    >
      <GeneratedCoverBody {...book} />
    </div>
  );
}
