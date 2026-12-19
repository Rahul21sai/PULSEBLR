// Cross-source NEAR-TWIN matching — the fallback behind the exact `clusterKey`.
//
// ── WHY THE EXACT KEY IS NOT ENOUGH ──────────────────────────────────────────────────────────
//
// `clusterKey` is normalized title + IST calendar day, and it must stay exact: it is stored,
// frozen at ingest, and grouped on by two cleanup scripts. But two real sightings of one event
// can miss it in two measured ways (scripts/diag-gids-dupe.ts, 2026-09-27):
//
//   devevents  "Great International Developer Summit (GIDS)"       2027-04-27T00:00:00Z
//   company    "Great International Developer Summit (GIDS) 2027"  2027-04-26T10:00:00Z
//
//   1. THE YEAR. One title carries the edition year and one does not, so the normalized
//      titles differ by the token "2027". The year is redundant with the date the key already
//      carries, but stripping it inside `normalizeTitleForMatch` would re-key every stored
//      event whose title has a year in it — each would stop matching its own next sighting and
//      the feed would fill with exactly the duplicates this module exists to remove. So the
//      year is ignored HERE, in a comparison, never in the stored key.
//
//   2. THE DAY. developers.events is DATE-ONLY: all 9583 date values in its dataset are
//      00:00:00.000Z (measured). A date has no time and no zone, so a sighting from it pins the
//      calendar day at best, and any other source's day can legitimately sit one either side of
//      it. For GIDS the other side is simply wrong — developersummit.com's own page says
//      "27-30 Apr 2027" while its JSON-LD says 2027-04-26 — and no key built from a day can
//      absorb a source that disagrees with itself.
//
// ── WHAT KEEPS IT NARROW ─────────────────────────────────────────────────────────────────────
//
//   · Titles must be EQUAL after normalization and year removal. Digits other than the event's
//     own year survive, so "#107" and "#108" never meet. The two exceptions for a leading
//     "IC :" label require corroborating platform, venue and occurrence evidence.
//   · The ±1 IST day window opens ONLY when at least one side is date-only. Two precise
//     sightings must share an IST day — a nightly show, or "Dev Days" at two different venues on
//     consecutive days (a real pair in the corpus), stays two events.
//   · Cities must not disagree.
//   · A hand-entered (owned) row is never a candidate. CLAUDE.md §12: merging into one is
//     silent data loss, not a tidy-up.

import { decodeEntities, normalizeTitleForMatch } from './text';
import type { RawEvent } from './types';

/** City search returns URLs while Meetup's group calendar uses an ICS UID.
 * Only a numbered event page identifies one occurrence across reschedules.
 * Preserve explicit recurrence suffixes and any conflicting native IDs. */
export function meetupEventUid(event: Pick<MatchSighting, 'source' | 'sourceUrl' | 'sourceEventId'>): string | undefined {
  if (event.source !== 'meetup') return;
  const page = /^https?:\/\/(?:www\.)?meetup\.com\/[\w-]+\/events\/(\d+)\/?(?:\?[^#]*)?$/i;
  const id = page.exec(event.sourceUrl ?? '')?.[1];
  if (!id) return;
  const uid = 'event_' + id + '@meetup.com';
  const key = event.sourceEventId;
  if (key && key !== uid && page.exec(key)?.[1] !== id) return;
  return uid;
}

/** A listing page can advertise several talks or distinct performances under a shared URL. */
export function rawOccurrenceKey(event: RawEvent): string {
  const uid = meetupEventUid(event);
  if (uid) return JSON.stringify([event.source, uid]);
  const identity = event.sourceEventId || [event.sourceUrl, decodeEntities(event.title), event.venue ?? ''];
  return JSON.stringify([event.source, identity, +event.startDateTime]);
}


/** Sources whose timestamps carry a calendar DATE only. Measured, not assumed — see header. */
export const DATE_ONLY_SOURCES: ReadonlySet<string> = new Set(['devevents']);

const DAY_MS = 86_400_000;

const istDayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** YYYY-MM-DD in IST — the same bucketing `Event.generateClusterKey` uses. */
export function istDayKey(date: Date): string {
  return istDayFormatter.format(date);
}

/** Whole IST calendar days between two instants, unsigned. */
export function istDayGap(a: Date, b: Date): number {
  const am = Date.parse(`${istDayKey(a)}T00:00:00Z`);
  const bm = Date.parse(`${istDayKey(b)}T00:00:00Z`);
  return Math.round(Math.abs(am - bm) / DAY_MS);
}

/**
 * Does this sighting know only the DATE?
 *
 * Both conditions, deliberately. The source alone is not enough once a merge has upgraded a
 * devevents document to a precise time from another source — that document is no longer
 * date-only, and treating it as such would let the next precise sighting overwrite the time
 * again. The midnight alone is not enough either: a real event can start at 05:30 IST.
 */
export function isDateOnlyStart(source: string | undefined, start: Date, dateOnlyStart?: boolean): boolean {
  if (dateOnlyStart !== undefined) return dateOnlyStart;
  if (!source || !DATE_ONLY_SOURCES.has(source)) return false;
  return start.toISOString().endsWith('T00:00:00.000Z');
}

/**
 * The comparison title: `normalizeTitleForMatch` minus a token equal to this sighting's own
 * IST year. Only the event's OWN year — "Foo 2025 Retrospective" on a 2027 date keeps its 2025.
 * Returns '' when nothing meaningful is left, which never matches.
 */
export function matchTitle(title: string, start: Date): string {
  const year = istDayKey(start).slice(0, 4);
  const cleaned = decodeEntities(title)
    .replace(/\s*\[(?:bengaluru|bangalore)\s+in[-\s]+person\s+meetup\]\s*$/i, '')
    .replace(/\bC\+\+/gi, 'cplusplus').replace(/\bC#/gi, 'csharp');
  const kept = normalizeTitleForMatch(cleaned)
    .split(' ')
    .filter(token => token && token !== year);
  // The stored legacy cluster key is ASCII. Retain local-script words in the
  // comparison so two Kannada titles with the same English suffix stay distinct.
  const localWords = Array.from(cleaned.normalize('NFC').matchAll(/[\p{L}\p{M}]+/gu), m => m[0])
    .filter(word => /[^\p{Script=Latin}\p{M}]/u.test(word));
  const joined = [...kept, ...localWords].join(' ');
  // A title that was nothing but a year and noise is not an identity.
  return joined.replace(/\s/g, '').length >= 4 ? joined : '';
}

/** Bengaluru under any spelling folds to one value; unknown is ''. */
function canonicalCity(city: string | undefined): string {
  const text = (city || '').trim().toLowerCase();
  if (!text) return '';
  if (/\b(bengaluru|bangalore|blr)\b/.test(text)) return 'bengaluru';
  return text;
}

export interface MatchSighting {
  title: string;
  description?: string;
  startDateTime: Date;
  dateOnlyStart?: boolean;
  source?: string;
  city?: string;
  venue?: string;
  sourceUrl?: string;
  sourceEventId?: string;
  createdByUserId?: string;
  deletedAt?: Date | null;
  supersededBy?: unknown;
}

/** The numeric AllEvents listing ID survives a title or URL-slug edit. */
export function allEventsListingId(sourceUrl?: string): string | undefined {
  if (!sourceUrl) return undefined;
  try {
    const url = new URL(sourceUrl);
    if (!/^(?:www\.)?allevents\.in$/i.test(url.hostname)) return undefined;
    return /\/(\d{8,})\/?$/.exec(url.pathname)?.[1];
  } catch {
    return undefined;
  }
}

function venueKey(venue?: string): string {
  const key = (venue || '').toLowerCase().replace(/\b(?:bangalore|bengaluru|india|blr)\b/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // Only the bare KTPO site and its locality are aliases. Keep hall and room names intact.
  return /^(?:karnataka trade promotion organi[sz]ation(?: ktpo)?|ktpo)(?: whitefield)?$/.test(key) ? 'ktpo' : key;
}

// A cross-post can append a street address to the other source's venue name.
// A shared prefix alone is unsafe: two rooms, branches or stages can host
// simultaneous sessions. The shorter value must be the entire named venue.
function venueWithAddress(name: string, full?: string): boolean {
  if (!full || name.length < 9 || !name.includes(' ')) return false;
  const comma = full.indexOf(',');
  if (comma < 0 || venueKey(full.slice(0, comma)) !== name) return false;
  const rest = venueKey(full.slice(comma + 1));
  if (/\b(?:room|hall|auditorium|tower|block|campus|branch|stage|track|suite)\b/.test(rest)) return false;
  return /\b(?:road|rd|street|avenue|lane|cross|main|560\d{3})\b/.test(rest);
}

const IC_LABEL = /^IC\s*:\s*/i;
const EVENTBRITE_TICKET = /^https:\/\/(?:www\.)?eventbrite\.(?:com|in)\/e\/[^/?#]+-tickets-(\d+)\/?(?:[?#]|$)/i;

// Industry Connect uses a labelled Meetup title and a plain Eventbrite title.
// Only the two observed names of this Bengaluru campus are aliases here. A
// room, branch or other suffix is distinct, even for a simultaneous session.
function isIndustryConnectCrossPost(a: MatchSighting, b: MatchSighting): boolean {
  const [meetup, ticket] = a.source === 'meetup' ? [a, b] : [b, a];
  if (ticket.source !== 'eventbrite' || !meetupEventUid(meetup) ||
      meetup.dateOnlyStart || ticket.dateOnlyStart || +meetup.startDateTime !== +ticket.startDateTime) return false;
  const id = EVENTBRITE_TICKET.exec(ticket.sourceUrl ?? '')?.[1];
  if (!id || (ticket.sourceEventId && EVENTBRITE_TICKET.exec(ticket.sourceEventId)?.[1] !== id)) return false;
  if (!IC_LABEL.test(meetup.title) || meetup.title.replace(IC_LABEL, '') !== ticket.title) return false;
  const title = matchTitle(ticket.title, ticket.startDateTime);
  return title.length >= 32 && title.split(' ').length >= 5 &&
    venueKey(meetup.venue) === 'cmrit college' && venueKey(ticket.venue) === 'cmr institute of technology';
}

// Some Eventbrite reposts prepend "IC :" and get a fresh ticket URL. Never strip
// prefixes globally or equate two ticket IDs on just a title and a placeholder time.
function isEventbriteRepost(a: MatchSighting, b: MatchSighting): boolean {
  if (a.source !== 'eventbrite' || b.source !== 'eventbrite' ||
      !a.dateOnlyStart || !b.dateOnlyStart || +a.startDateTime !== +b.startDateTime) return false;
  const [tagged, plain] = IC_LABEL.test(a.title) ? [a, b] : [b, a];
  if (!IC_LABEL.test(tagged.title) || plain.title.length < 24 ||
      tagged.title.replace(IC_LABEL, '') !== plain.title) return false;
  const venue = venueKey(a.venue);
  if (venue.length < 9 || venue !== venueKey(b.venue)) return false;
  const copy = a.description?.trim();
  if (!copy || copy.length < 80 || copy === plain.title || copy === tagged.title || copy !== b.description?.trim()) return false;
  return [a, b].every(row => EVENTBRITE_TICKET.test(row.sourceEventId || row.sourceUrl || ''));
}

/** Are these two sightings the same event? The predicate — see the header for every rule. */
export function isNearTwin(a: MatchSighting, b: MatchSighting): boolean {
  if (a.createdByUserId || b.createdByUserId || a.source === 'manual' || b.source === 'manual') return false;

  const meetup = meetupEventUid(a);
  if (meetup && meetup === meetupEventUid(b)) return true;
  const aid = a.source === 'allevents' && allEventsListingId(a.sourceUrl);
  const bid = b.source === 'allevents' && allEventsListingId(b.sourceUrl);
  if (aid && bid && aid === bid && +a.startDateTime === +b.startDateTime) return true;
  const ca = canonicalCity(a.city);
  const cb = canonicalCity(b.city);
  if (ca && cb && ca !== cb) return false;

  const ta = matchTitle(a.title, a.startDateTime);
  const tb = matchTitle(b.title, b.startDateTime);
  if (!ta || !tb) return false;
  if (ta !== tb) return isEventbriteRepost(a, b) || isIndustryConnectCrossPost(a, b);

  const gap = istDayGap(a.startDateTime, b.startDateTime);
  const eitherDateOnly =
    isDateOnlyStart(a.source, a.startDateTime, a.dateOnlyStart) ||
    isDateOnlyStart(b.source, b.startDateTime, b.dateOnlyStart);
  const va = venueKey(a.venue);
  const vb = venueKey(b.venue);
  // A morning and an evening session at the same venue can have identical titles.
  if (!eitherDateOnly && +a.startDateTime !== +b.startDateTime) return false;
  if (va && vb && va !== vb) {
    if (eitherDateOnly || !a.source || !b.source || a.source === b.source || ta.length < 12) return false;
    if (!venueWithAddress(va, b.venue) && !venueWithAddress(vb, a.venue)) return false;
  }
  if (aid && bid && aid !== bid) return false;
  if (a.source && a.source === b.source && a.source !== 'devevents' &&
      a.sourceEventId && b.sourceEventId && a.sourceEventId !== b.sourceEventId) return false;
  // Legacy developers.events dates can disagree with an organizer by one day.
  // Other date-only inputs establish the local day, never a neighboring performance.
  if (gap === 0) return true;
  return gap === 1 && [a, b].some(row =>
    row.source === 'devevents' && isDateOnlyStart(row.source, row.startDateTime, row.dateOnlyStart));
}

/**
 * An exact start is strongest, then the same IST day. Two equally plausible cards
 * need review: an imprecise calendar entry cannot choose between neighboring shows.
 */
export function pickNearTwin<T extends MatchSighting>(
  incoming: MatchSighting,
  candidates: readonly T[]
): T | undefined {
  let best: T | undefined;
  let bestRank = Infinity;
  for (const candidate of candidates) {
    if (!isNearTwin(incoming, candidate)) continue;
    const bothTimed = !isDateOnlyStart(incoming.source, incoming.startDateTime, incoming.dateOnlyStart) &&
      !isDateOnlyStart(candidate.source, candidate.startDateTime, candidate.dateOnlyStart);
    const timeRank = bothTimed && +incoming.startDateTime === +candidate.startDateTime ? 0 :
      1 + istDayGap(incoming.startDateTime, candidate.startDateTime);
    // All live matches (ranks 0–2) outrank suppressed copies. A deleted row
    // or a superseded alias can absorb a re-post when no live match remains.
    const rank = candidate.deletedAt || candidate.supersededBy ? timeRank + 3 : timeRank;
    if (rank < bestRank) {
      bestRank = rank;
      best = candidate;
    } else if (rank === bestRank) {
      best = undefined;
    }
  }
  return best;
}

/** How far either side of a sighting's start the candidate query must reach. */
export const NEAR_TWIN_QUERY_WINDOW_MS = 2 * DAY_MS;

/**
 * Should a merge replace `existing`'s time with `incoming`'s? Only to UPGRADE a date-only start to
 * a precise one on the SAME IST day.
 *
 * Never the reverse — a date-only sighting knows less. And never across days: when a precise
 * source disagrees with the date-only one about the day itself, that is a conflict, not an
 * improvement, and a merge may only fill gaps or improve values (CLAUDE.md §2). GIDS is exactly
 * this case, and the date-only side is the one its organiser's own page agrees with.
 */
export function preciseTimingUpgrade(
  existing: { source?: string; startDateTime: Date; dateOnlyStart?: boolean; endDateTime?: Date | null },
  incoming: { source?: string; startDateTime: Date; dateOnlyStart?: boolean; endDateTime?: Date | null }
): { startDateTime: Date; endDateTime?: Date } | null {
  if (!isDateOnlyStart(existing.source, existing.startDateTime, existing.dateOnlyStart)) return null;
  if (isDateOnlyStart(incoming.source, incoming.startDateTime, incoming.dateOnlyStart)) return null;
  if (istDayGap(existing.startDateTime, incoming.startDateTime) !== 0) return null;
  return {
    startDateTime: incoming.startDateTime,
    endDateTime: incoming.endDateTime ?? undefined,
  };
}
