import type { RawEvent } from './types';
import { cleanSearchUrl } from '../flagship-search';

// Shared by organizer calendars and community chapters. A city or a promised
// location by itself is insufficient for planning a trip to an event.
export const CLOSED = /\b(?:invitation[- ]only|invite[- ]only|by invitation|private (?:event|dinner|roundtable)|closed[- ]door|(?:employees?|staff|members?|partners?|customers?)[- ]only|internal event|sold[- ]out|fully booked|cancelled|canceled|postponed|registration(?:s)? (?:is |are )?closed|waitlist only|register (?:your )?interest)\b/i;
export const UNKNOWN_VENUE = /^(?:bengaluru|bangalore|blr)(?:,?\s*(?:karnataka|india))*$|\b(?:tba|tbd|online|virtual|undisclosed|to be (?:announced|confirmed)|shared (?:on|after)|secret location)\b/i;

// A cross-post on a different platform sometimes points back to a sold-out
// organizer page. Only an exact URL or an explicit RSVP reference can veto it.
export function linksToUnavailable(event: Pick<RawEvent, 'sourceUrl' | 'applyLink' | 'description'>, unavailable: ReadonlySet<string>) {
  if (!unavailable.size) return false;
  const blocked = (url: string) => {
    // Strip known tracking only. A query parameter can identify another edition.
    const key = cleanSearchUrl(url)?.replace(/\/$/, '');
    return !!key && unavailable.has(key);
  };
  if ((event.sourceUrl && blocked(event.sourceUrl)) || (event.applyLink && blocked(event.applyLink))) return true;
  const references = (event.description || '').matchAll(/\b(?:rsvp|register|registration)(?: here| link)?[:*\s\[(]*(https:\/\/[^\s<>)\]]+)/gi);
  for (const match of references) {
    if (blocked(match[1])) return true;
  }
  return false;
}
