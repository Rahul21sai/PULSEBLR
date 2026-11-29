import { startTimeKnown } from './time-known';

/**
 * Suppress only confident copies in the landing view. Same-day/recurring, differently timed or
 * differently hosted sessions are intentionally distinct. This does not merge or delete records.
 */
export interface CuratedOccurrence {
  title: string;
  startDateTime: string;
  dateOnlyStart?: boolean;
  source?: string | null;
  organizer?: string | null;
  venue?: string | null;
}

function words(value?: string | null): string {
  return (value ?? '').normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
}

export function curatedOccurrenceKey(event: CuratedOccurrence): string | null {
  const starts = Date.parse(event.startDateTime);
  const title = words(event.title);
  const organizer = words(event.organizer);
  const venue = words(event.venue);
  if (!Number.isFinite(starts) || !startTimeKnown(event) || !title || !organizer || !venue) return null;
  return JSON.stringify([title, starts, organizer, venue]);
}

/** Accept a row when the preceding sections have not already rendered the verified occurrence. */
export function claimCuratedOccurrence(event: CuratedOccurrence, seen: Set<string>): boolean {
  const key = curatedOccurrenceKey(event);
  if (!key) return true;
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
}
