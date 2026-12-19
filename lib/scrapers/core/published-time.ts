import { scrapedEnd } from '../../events/date-range';
import { safeFetch } from '../../security/safe-fetch';
import { allEventsListingId, istDayKey } from './event-match';
import { rawEventsFromHtml } from './jsonld';
import { mapPool } from './http';

interface Listing {
  title: string;
  source: string;
  sourceUrl: string;
  startDateTime: Date;
  dateOnlyStart?: boolean;
  endDateTime?: Date | null;
}

interface Comparison {
  status: 'unmatched' | 'dayAgrees' | 'differentStart' | 'startOnly' | 'agrees' |
    'missingEnd' | 'differentEnd' | 'preciseTime' | 'ambiguous';
  verifiedStart?: Date;
  verifiedEnd?: Date;
}

const canonical = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

function ticketId(source: string, url: string) {
  if (source === 'allevents') return allEventsListingId(url);
  if (source === 'eventbrite') return /^https:\/\/(?:www\.)?eventbrite\.(?:com|in)\/e\/[^/?#]+-tickets-(\d+)\/?(?:[?#]|$)/i.exec(url)?.[1];
  if (source === 'meetup') return /^https:\/\/(?:www\.)?meetup\.com\/[\w-]+\/events\/(\d+|[a-z0-9]{10,31})\/?(?:[?#]|$)/i.exec(url)?.[1];
}

// An Eventbrite or AllEvents directory can list just the day. Never pick
// between multiple performances or move a listing to another Bengaluru day.
export function compareSource(row: Listing, body: string, finalUrl: string): Comparison {
  const events = rawEventsFromHtml(body, { source: row.source, baseUrl: finalUrl })
    .filter(e => canonical(e.title) === canonical(row.title));
  if (!events.length || !Number.isFinite(+row.startDateTime)) return { status: 'unmatched' };
  if (row.dateOnlyStart) {
    const day = istDayKey(row.startDateTime);
    const sameDay = events.filter(e => istDayKey(e.startDateTime) === day);
    if (!sameDay.length) return { status: 'differentStart' };
    if (sameDay.every(e => e.dateOnlyStart)) return { status: 'dayAgrees' };
    const id = ticketId(row.source, row.sourceUrl);
    if (!id || id !== ticketId(row.source, finalUrl) || sameDay.length !== 1) return { status: 'ambiguous' };
    const [event] = sameDay;
    const linkedId = ticketId(row.source, event.sourceUrl);
    if (linkedId && linkedId !== id) return { status: 'unmatched' };
    const end = scrapedEnd(event.startDateTime, event.endDateTime);
    if (!end || end <= event.startDateTime) return { status: 'startOnly' };
    return { status: 'preciseTime', verifiedStart: event.startDateTime, verifiedEnd: end };
  }
  // A precise listing must match to the instant. A wall-clock change or a
  // placeholder in a directory is insufficient evidence to change a timed event.
  const same = events.filter(e => !e.dateOnlyStart && +e.startDateTime === +row.startDateTime);
  if (!same.length) return { status: 'differentStart' };
  const ends = new Set(same.map(e => scrapedEnd(row.startDateTime, e.endDateTime)?.getTime()));
  const [end] = ends;
  if (ends.size !== 1 || end === undefined || end === +row.startDateTime) return { status: 'startOnly' };
  return {
    status: row.endDateTime == null ? 'missingEnd' : +row.endDateTime === end ? 'agrees' : 'differentEnd',
    verifiedEnd: new Date(end),
  };
}

export async function checkPublishedTime(row: Listing) {
  const page = await safeFetch(row.sourceUrl, { timeoutMs: 8000 });
  if (page.status !== 200 || page.truncated) return null;
  const id = ticketId(row.source, row.sourceUrl);
  if (id && id !== ticketId(row.source, page.finalUrl)) return null;
  if (row.source === 'meetup' && !id) return null;
  if (row.source === 'luma' && !/^https:\/\/(?:www\.)?(?:lu\.ma|luma\.com)\//i.test(page.finalUrl)) return null;
  return compareSource(row, page.body, page.finalUrl);
}

// The directory's original dedup hash still identifies its next sighting.
// All upgrades preserve the IST day (and hence the cluster key).
export async function enrichPublishedTimes(rows: Array<Listing & { isTechEvent: boolean }>) {
  const candidates = rows.filter(row => row.isTechEvent &&
    (row.dateOnlyStart || (row.source === 'meetup' && !row.endDateTime)) &&
    ticketId(row.source, row.sourceUrl))
    .sort((a, b) => +a.startDateTime - +b.startDateTime).slice(0, 24);
  const results = await mapPool(candidates, 2, checkPublishedTime);
  let updated = 0;
  for (const [index, row] of candidates.entries()) {
    const result = results[index];
    if (!result?.verifiedEnd) continue;
    if (result.verifiedStart) {
      row.startDateTime = result.verifiedStart;
      row.dateOnlyStart = false;
    }
    row.endDateTime = result.verifiedEnd;
    updated++;
  }
  return updated;
}
