// Rows in this file are reviewed against a public organizer listing before merge.
import reviewedEvents from '../data/reviewed-events.json';
import { parseEventDateTime } from '../../events/manual-input';
import { IST, todayKeyIST } from '../../format';
import type { RawEvent, ScrapeResult } from '../core/types';
import { isDateOnlyStart, istDayGap, matchTitle, type MatchSighting } from '../core/event-match';

export const REVIEWED_EVENTS_URL =
  'https://github.com/Rahul21sai/PULSEBLR/blob/main/lib/scrapers/data/reviewed-events.json';

const fields = [
  'id', 'title', 'organizer', 'publicEventUrl', 'city', 'venue',
  'date', 'startTime', 'endDate', 'endTime', 'description',
] as const;
type ReviewRow = Partial<Record<typeof fields[number], string>>;

// A reviewed link is the organizer's public event page. No mailbox links,
// meeting joins, personalised registration queries or URL shorteners.
function publicListing(value?: string): URL | undefined {
  if (!value?.startsWith('https://')) return;
  let url: URL;
  try { url = new URL(value); } catch { return; }
  if (url.username || url.password || url.hash || url.port) return;
  // Some organizers publish the edition ID as the entire query string. All
  // other queries, including combinations with tracking parameters, stay out.
  if (url.search && !(
    (url.hostname === 'msevents.microsoft.com' && url.pathname === '/event' && /^\?id=\d+$/.test(url.search)) ||
    (url.hostname === 'www.goavo.ai' && url.pathname === '/meetups/view/' && /^\?slug=[a-z0-9]+(?:-[a-z0-9]+)*$/.test(url.search))
  )) return;
  const host = url.hostname;
  if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(host) ||
      /\.(?:local|localhost|internal|invalid|test)$/.test(host)) return;
  if (/(^|\.)(?:office\.com|office365\.com|outlook\.com|outlook\.live\.com|sharepoint\.com|mail\.google\.com|teams\.microsoft\.com|zoom\.us|meet\.google\.com|wa\.me|whatsapp\.com|bit\.ly|t\.co|aka\.ms)$/.test(host)) return;
  return url;
}

// The venue text can differ between native and reviewed listings. A shared
// landing page alone cannot identify an occurrence or resolve a reschedule.
export function sameOrganizerOccurrence(a: MatchSighting, b: MatchSighting): boolean {
  if (!a.sourceUrl || a.sourceUrl.replace(/\/$/, '') !== b.sourceUrl?.replace(/\/$/, '')) return false;
  if (istDayGap(a.startDateTime, b.startDateTime) !== 0) return false;
  const title = matchTitle(a.title, a.startDateTime);
  if (!title || title !== matchTitle(b.title, b.startDateTime)) return false;
  return +a.startDateTime === +b.startDateTime ||
    isDateOnlyStart(a.source, a.startDateTime, a.dateOnlyStart) ||
    isDateOnlyStart(b.source, b.startDateTime, b.dateOnlyStart);
}

const editionsByUrl = new Map<string, RawEvent[]>();
for (const row of reviewedEvents) {
  try {
    const { event } = parseRow(row);
    const key = event.sourceUrl.replace(/\/$/, '');
    const editions = editionsByUrl.get(key) ?? [];
    editions.push(event);
    editionsByUrl.set(key, editions);
  } catch {
    // readReviewedEvents reports a per-row validation error in source health.
  }
}

export function reviewedEditionFor(event: MatchSighting): string | undefined {
  if (!event.sourceUrl) return;
  const matches = editionsByUrl.get(event.sourceUrl.replace(/\/$/, ''))?.filter(
    edition => sameOrganizerOccurrence(edition, event)
  );
  return matches?.length === 1 ? matches[0].sourceEventId : undefined;
}

function istMoment(date?: string, time = '00:00'): Date | undefined {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return;
  return parseEventDateTime(`${date}T${time}`);
}

function parseRow(input: unknown): { event: RawEvent; lastDay: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.entries(input).some(([key, value]) => !fields.some(f => f === key) ||
        typeof value !== 'string' || !value.trim())) throw new Error('unexpected or empty field');
  const row = input as ReviewRow;
  if (!row.id || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.id) || !row.title ||
      !row.organizer || !row.description || !row.date || row.city !== 'Bengaluru') {
    throw new Error('missing edition ID, public event details or Bengaluru location');
  }
  if ([row.title, row.venue, row.organizer, row.description].some(value =>
    value && /(?:https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|<[^>]+>)/i.test(value))) {
    throw new Error('public text must be plain text without embedded links or email addresses');
  }
  const url = publicListing(row.publicEventUrl);
  if (!url) throw new Error('expected a clean public organizer event URL');
  const start = istMoment(row.date, row.startTime);
  const lastDay = row.endDate ?? row.date;
  const end = row.endTime ? istMoment(lastDay, row.endTime) : undefined;
  if (!start || !lastDay || !istMoment(lastDay) || lastDay < row.date ||
      (row.endTime && (!end || end <= start))) throw new Error('invalid event date or time range');

  return {
    lastDay,
    event: {
      title: row.title, organizer: row.organizer, description: row.description,
      source: 'company', sourceUrl: url.href, sourceEventId: `reviewed:${row.id}`,
      city: row.city, venue: row.venue, rawFormat: 'offline', isFree: null,
      startDateTime: start, dateOnlyStart: !row.startTime, endDateTime: end, timezone: IST,
    },
  };
}

export function readReviewedEvents(rows: readonly unknown[] = reviewedEvents, now = new Date()): ScrapeResult {
  const startedAt = new Date();
  const today = todayKeyIST(now);
  const events: RawEvent[] = [];
  const errors: string[] = [];
  const ids = new Set<string>();
  const occurrences = new Set<string>();
  for (const [index, row] of rows.entries()) {
    try {
      const { event, lastDay } = parseRow(row);
      // An edition can reuse a previous year's URL. The reviewed ID survives a
      // reschedule. The same URL and instant cannot identify two editions here.
      const occurrence = JSON.stringify([event.sourceUrl.replace(/\/$/, ''), +event.startDateTime]);
      if (ids.has(event.sourceEventId!) || occurrences.has(occurrence)) throw new Error('duplicate edition');
      ids.add(event.sourceEventId!);
      occurrences.add(occurrence);
      if (lastDay >= today && (!event.endDateTime || event.endDateTime > now)) events.push(event);
    } catch (error) {
      errors.push(`Row ${index + 1}: ${error instanceof Error ? error.message : 'invalid row'}`);
    }
  }
  return { sourceId: 'reviewed-events', label: 'Reviewed organizer events', events, errors,
    startedAt, durationMs: Date.now() - +startedAt };
}
