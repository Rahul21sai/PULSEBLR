import { orderedEnd } from './events/date-range';

// Date, time and label formatting for the UI.
//
// EVERYTHING here is pinned to Asia/Kolkata. PulseBLR is a Bengaluru product, so
// "Tonight" and "Tomorrow" must mean the user's day even when the code runs on a
// UTC server or the browser's clock is set elsewhere. Using the ambient locale
// (what `new Date().toLocaleString()` does) would put a 9 PM IST event on the
// wrong day for a server-rendered page.

export const IST = 'Asia/Kolkata';

const timeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const dayLabelFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

const fullDateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const dayKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: IST,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * No weekday, for the 42px-wide time rail on a phone.
 *
 * `dayLabelIST` ("Sat, 15 Aug") is the right label above a day GROUP, where there is a full row
 * to put it in. It does not fit the rail gutter, and the gutter is the only place a date can go
 * under a RANKED sort — that view has no day headings, because grouping a ranked list by day
 * would re-sort it chronologically and throw the ranking away.
 */
const shortDateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST,
  day: 'numeric',
  month: 'short',
});

/** 24-hour clock time in IST, e.g. "19:30". */
export function timeIST(date: Date | string): string {
  return timeFormatter.format(new Date(date));
}

/** Stable YYYY-MM-DD key for the IST calendar day — used to group the feed. */
export function dayKeyIST(date: Date | string): string {
  return dayKeyFormatter.format(new Date(date));
}

/** "Sat, 15 Aug" in IST. */
export function dayLabelIST(date: Date | string): string {
  return dayLabelFormatter.format(new Date(date));
}

/** "15 Aug" in IST — the compact form, for the time rail. See shortDateFormatter. */
export function shortDateIST(date: Date | string): string {
  return shortDateFormatter.format(new Date(date));
}

/*
 * ── THE DATE, SPLIT INTO PARTS, FOR THE COVER FALLBACK ──────────────────────────────────────
 *
 * 40% of the first 20 rows of the ranked feed carry no `imageUrl` (29% corpus-wide), so
 * `EventCover`'s fallback is not an edge case — it IS the feed's visual identity for two rows in
 * five. It used to render a two-letter monogram, which carries no information at all.
 *
 * The parts are formatted HERE rather than in the component for the reason the file header gives:
 * every date the UI shows must go through Asia/Kolkata, and a component that reaches for
 * `new Date().getDate()` would silently use the browser's zone. A 00:30 IST event would then sit on
 * the previous day's tile on a UTC server — the same class of bug the calendar's `dayKeyIST` note
 * records, in a place nobody would think to look.
 *
 * `en-IN` rather than `en-US`, which is not cosmetic: en-IN abbreviates September as **Sept**, and
 * the time rail's `shortDateIST` already prints "15 Sept" one gutter away. Two spellings of the
 * same month on one row reads as a rendering bug.
 */
const dateBlockDayFormatter = new Intl.DateTimeFormat('en-IN', { timeZone: IST, day: 'numeric' });
const dateBlockMonthFormatter = new Intl.DateTimeFormat('en-IN', { timeZone: IST, month: 'short' });
const dateBlockWeekdayFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST,
  weekday: 'short',
});

export interface DateBlock {
  /** Day of the month, no leading zero: "5", "15". */
  day: string;
  /** Abbreviated month: "Aug", "Sept". */
  month: string;
  /** Abbreviated weekday: "Sat". */
  weekday: string;
}

/** The IST date as separate parts, for the date tile a coverless event shows. */
export function dateBlockIST(date: Date | string): DateBlock {
  const d = new Date(date);
  return {
    day: dateBlockDayFormatter.format(d),
    month: dateBlockMonthFormatter.format(d),
    weekday: dateBlockWeekdayFormatter.format(d),
  };
}

/**
 * How many IST calendar days later the end is than the start. 0 for a same-day event.
 *
 * Derived from `dayKeyIST` rather than from a millisecond subtraction, so it can never disagree
 * with the day grouping the feed renders — both answer "which IST day is this on" through the
 * same formatter. A 23:00 → 01:00 event spans 1 day here even though it lasts two hours, which
 * is the answer the reader needs: the end is tomorrow.
 *
 * WHY THIS EXISTS. The time rail printed the end time unconditionally, so a multi-day event read
 * as ending before it began. Measured on the live corpus: 15 of the first 100 tech events span
 * more than one IST day, and the conference sources are the worst case because their dates are
 * date-only — `Great International Developer Summit` (three days) and `WeAreDevelopers Conference
 * India` (one day) both rendered as "05:30 / 05:30", identical start and end, which reads as a
 * data error rather than a long event.
 *
 * The keys are YYYY-MM-DD, parsed as UTC midnight, so the subtraction is whole days exactly.
 * IST has no DST, but going through the key means that would not matter either.
 */
export function istDaysSpanned(start: Date | string, end: Date | string): number {
  const startMs = Date.parse(`${dayKeyIST(start)}T00:00:00Z`);
  const endMs = Date.parse(`${dayKeyIST(end)}T00:00:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 0;
  return Math.max(0, Math.round((endMs - startMs) / 86_400_000));
}

/** "Saturday, 15 August 2026" in IST. */
export function fullDateIST(date: Date | string): string {
  return fullDateFormatter.format(new Date(date));
}

/*
 * ── THE CLOCK IS AN ARGUMENT, AND THAT IS NOT A CONVENIENCE ─────────────────────────────────
 *
 * These three read "now" to decide whether a date is Today or Tomorrow. Reading it from the
 * ambient clock made `dayHeading` UNTESTABLE for exactly the property that matters, and it did
 * so silently: `formatReminderEmail` already accepted a `now` and threaded it carefully through
 * its own logic, then called `dayHeading(start)`, which ignored it and asked `new Date()`.
 *
 * That is worse than not accepting `now` at all, because the signature invites a caller to
 * believe the injection works. Measured when the date rolled over mid-session: the reminder
 * suite's subject assertion went from `Today: BLR Kubernetes Meetup` to
 * `Thu, 10 Sept: BLR Kubernetes Meetup` overnight, with no code change — a test that passed
 * only on the day it was written, and a green CI that would have turned red at midnight IST.
 *
 * Production was correct by luck rather than by design: a reminder is sent the morning of the
 * event, so the real clock and the intended clock agreed. Any caller that does not share that
 * accident — a preview, a digest generated for another day, a backfill, a test — got the wrong
 * word. Defaulted so every existing call site is unchanged.
 */

/** Today's IST day key. */
export function todayKeyIST(now: Date = new Date()): string {
  return dayKeyIST(now);
}

/** IST day key N days from `now`. */
export function dayKeyOffsetIST(offsetDays: number, now: Date = new Date()): string {
  return dayKeyIST(new Date(now.getTime() + offsetDays * 24 * 3600 * 1000));
}

/**
 * Human day heading: "Today", "Tomorrow", or the dated form.
 * `Today` is deliberately not "Tonight" — the feed shows morning events too.
 *
 * The year is appended only when it differs from the current one. Without that,
 * a January 2027 event rendered as "Sat, 25 Jan" and read as a past date sitting
 * oddly in the middle of the feed.
 */
export function dayHeading(date: Date | string, now: Date = new Date()): string {
  const key = dayKeyIST(date);
  if (key === todayKeyIST(now)) return 'Today';
  if (key === dayKeyOffsetIST(1, now)) return 'Tomorrow';

  const year = key.slice(0, 4);
  const currentYear = todayKeyIST(now).slice(0, 4);
  return year === currentYear ? dayLabelIST(date) : `${dayLabelIST(date)} ${year}`;
}

/** Sentinel day key for the "Happening now" group. Sorts before any real date. */
export const NOW_GROUP_KEY = '0000-00-00';

/** True when the event has started but not yet finished. */
export function isHappeningNow(start: Date | string, end?: Date | string | null, now = Date.now()): boolean {
  const startMs = new Date(start).getTime();
  if (startMs > now) return false;
  // With no end time, treat a 3-hour window as "still on" — long enough to cover
  // a typical meetup, short enough that yesterday's event doesn't read as live.
  const endMs = end && orderedEnd(start, end) ? new Date(end).getTime() : startMs + 3 * 3600 * 1000;
  return endMs >= now;
}

/**
 * Has this event finished?
 *
 * The mirror of `isHappeningNow`, and it lives here for the same two reasons that one does.
 *
 * · **Purity at the call site.** `Date.now()` in a component's render body is impure, and React's own
 *   lint rule refuses it — correctly, because a value that changes between renders makes the output
 *   non-idempotent. Sealing the clock inside a named function keeps every caller pure.
 * · **One clock per question.** `EventActions` is hydrated, so if it asked the time itself the server
 *   would render with one instant and the browser re-render with another: an event ending within
 *   seconds of the request would produce a hydration mismatch, with the server saying "Register" and
 *   the client saying "This event has ended". Callers must decide ONCE, on the server, and pass the
 *   boolean down.
 *
 * Falls back to the START instant when there is no end, and the asymmetry with `isHappeningNow` is
 * deliberate: that one grants a 3-hour grace so a meetup still reads as live, because being wrong
 * there merely mislabels a badge. Being wrong HERE offers a ticket to something that has finished, so
 * this takes no grace at all — the moment a start-only event has begun it stops being registrable.
 */
export function hasEnded(start: Date | string, end?: Date | string | null, dateOnly = false, now = Date.now()): boolean {
  const endsAt = end && orderedEnd(start, end) ? end : start;
  if (!endsAt) return false;
  const ms = new Date(endsAt).getTime();
  if (!Number.isFinite(ms)) return false;
  return dateOnly ? dayKeyIST(endsAt) < todayKeyIST(new Date(now)) : ms < now;
}

/** "in 2h", "in 3 days", "started 40m ago" — relative to now, IST-agnostic. */
export function relativeTime(date: Date | string): string {
  const diffMs = new Date(date).getTime() - Date.now();
  const past = diffMs < 0;
  const minutes = Math.round(Math.abs(diffMs) / 60000);

  if (minutes < 1) return 'now';
  if (minutes < 60) return past ? `${minutes}m ago` : `in ${minutes}m`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return past ? `${hours}h ago` : `in ${hours}h`;

  const days = Math.round(hours / 24);
  if (days < 30) return past ? `${days}d ago` : `in ${days}d`;

  const months = Math.round(days / 30);
  return past ? `${months}mo ago` : `in ${months}mo`;
}

/** Duration like "2h", "90m", "3 days" — undefined when there's no end time. */
export function durationLabel(
  start: Date | string,
  end?: Date | string | null
): string | undefined {
  if (!end) return undefined;
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (ms <= 0) return undefined;
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes}m`;
  const hours = ms / 3600000;
  if (hours < 24) return hours % 1 === 0 ? `${hours}h` : `${hours.toFixed(1)}h`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'}`;
}

/** Only an explicitly free ticket may be labelled free. */
export function priceLabel(event: {
  isFree?: boolean | null;
  price?: number | null;
  priceMax?: number | null;
  currency?: string | null;
}): string {
  if (event.isFree === null && event.price == null) return 'Price unconfirmed';
  if (event.isFree) return 'Free';
  if (event.price == null || !Number.isFinite(event.price) || event.price <= 0) return 'Price unlisted';
  const symbol = !event.currency || event.currency === 'INR' ? '₹' : `${event.currency} `;
  if (event.priceMax && event.priceMax > event.price) {
    return `${symbol}${event.price}–${event.priceMax}`;
  }
  return `${symbol}${event.price}`;
}

/**
 * Flatten the markdown syntax in a scraped description to readable plain text.
 *
 * Measured 2026-08-24: 494 of 1201 upcoming events (141 of them `isTechEvent`) carry `**bold**`,
 * 271 carry `[text](url)` and 135 carry `#` headings — 491 of those from Meetup, the largest
 * source. `app/events/[id]/page.tsx` renders the description in a `<p>` with `whitespace-pre-line`,
 * so all of that syntax reached the reader literally: `**Details**`, `## 🚀 Supercharging Agents`,
 * `Register [here](https://lu.ma/abc)`.
 *
 * STRIPPED RATHER THAN RENDERED, on purpose. Rendering would need a markdown library plus a
 * sanitizer, and a description is untrusted third-party text scraped from a page we do not
 * control — that is an HTML-injection surface this app has consistently refused to open (compare
 * the CSV formula escaping in `lib/scan/csv.ts` and the SSRF guard). Stripping is a pure string
 * transform: no dependency, nothing to sanitize, and it cannot execute anything.
 *
 * The order below matters. Links and images go first so their bracket text survives the emphasis
 * pass; bold goes before italic so `**x**` is not seen as `*` + `x*`.
 *
 * What it deliberately does NOT touch, because over-stripping is the failure mode here:
 *   · `snake_case_names` — `_` emphasis is not handled at all, only `__bold__`
 *   · `2 * 3` — the italic pass requires the `*` to hug non-space text on both sides
 *   · bare URLs — left intact and readable
 */
export function stripMarkdown(text: string): string {
  return (
    text
      // Images before links: both are bracketed, and `!` must not survive as stray punctuation.
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      // Horizontal rules, before the bullet pass can read `---` as a list marker.
      .replace(/^[ \t]*([-*_])\1{2,}[ \t]*$/gm, '')
      .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
      .replace(/^[ \t]*>[ \t]?/gm, '')
      .replace(/^[ \t]*[*+-][ \t]+/gm, '• ')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/~~([^~]+)~~/g, '$1')
      .replace(/`([^`\n]+)`/g, '$1')
      // Italic last, and only when the asterisks hug the text — so "2 * 3" is untouched.
      .replace(/\*(\S[^*\n]*?\S|\S)\*/g, '$1')
      // Stripping headings and rules leaves runs of blank lines behind.
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

/**
 * Drop comma-separated segments that an earlier segment already said.
 *
 * Scraped venue strings are address lines joined by the source, and several sources append the
 * city more than once. Measured 2026-08-24: 10 upcoming events, ALL of them `isTechEvent`, so
 * all of them in the default feed — `To Be Announced, Bangalore, Bangalore, Bangalore` and
 * `Nokia L5 Manyata Business Park, …, Bengaluru, Bengaluru`. On a card truncated at 220px the
 * repetition is often the only part still visible, so the location line reads as broken.
 *
 * Cleaned at DISPLAY time rather than at ingest, on purpose. The repetition is in the stored
 * `venue` for rows already in the database, and ingestion merges rather than replaces — a
 * scraper-side fix would leave every existing row dirty until a backfill, while this corrects
 * all six render sites at once and cannot corrupt data because it writes nothing.
 *
 * First occurrence wins so the order the source chose is preserved; comparison is
 * case-insensitive because sources vary the casing of the same segment.
 */
function dropRepeatedSegments(text: string): string {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const raw of text.split(',')) {
    const segment = raw.trim();
    if (!segment) continue;
    const key = segment.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(segment);
  }
  return kept.join(', ');
}

/** Best available single-line location string. */
export function locationLabel(event: {
  format?: string;
  venue?: string | null;
  area?: string | null;
  city?: string | null;
}): string {
  if (event.format === 'online') return 'Online';
  const venue = event.venue ? dropRepeatedSegments(event.venue) : '';
  if (venue && event.area && !venue.includes(event.area)) {
    return `${venue} · ${event.area}`;
  }
  return venue || event.area || event.city || 'Bengaluru';
}

/**
 * Deterministic accent per category, used for the cover fallback and pills.
 * Deterministic matters: the same event must not change colour between renders
 * or between the list and the detail page.
 */
const CATEGORY_ACCENTS: Record<string, string> = {
  // Tech topics — the palette users see most, so these carry the distinct hues.
  'AI/ML': '#0071E3',
  'Data/Analytics': '#5856D6',
  'Cloud/DevOps': '#5AC8FA',
  'Web/Mobile': '#FF9500',
  'Cybersecurity': '#FF3B30',
  'Open Source': '#30D158',
  'Hardware/Robotics': '#64D2FF',
  'Blockchain/Web3': '#AF52DE',
  'Gaming/XR': '#FF2D55',
  'Product/Design': '#BF5AF2',
  // Kind of gathering
  'Hackathon': '#FF375F',
  'Conference': '#32ADE6',
  'Meetup': '#FF9F0A',
  'Workshop': '#A2845E',
  'Career/Hiring': '#248A3D',
  'Startup/Founders': '#FFB340',
  // Non-tech tail — deliberately muted so tech topics stay visually dominant.
  'Business/Finance': '#8E8E93',
  'Science/Research': '#5E5CE6',
  'Community/Social': '#9A9AA0',
  'Arts/Culture': '#C77DBB',
  'Health/Fitness': '#32D74B',
  'Other': '#8E8E93',
};

export function categoryAccent(category?: string): string {
  return (category && CATEGORY_ACCENTS[category]) || '#8E8E93';
}

/** Two-letter monogram for a cover fallback. */
export function monogram(title: string): string {
  const words = title.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/);
  if (words.length === 0) return '??';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}
