// Public Eventbrite city and topic directories publish schema.org Event nodes.
// Follow their pagination hints with a bounded page number on the same directory.

import { ticketTitle } from '../core/ticket-status';
import { rawOccurrenceKey } from '../core/event-match';
import { RawEvent, ScrapeResult } from '../core/types';
import { fetchText, HttpError } from '../core/http';
import { rawEventsFromHtml } from '../core/jsonld';
import { isBengaluru, offCityReason } from '../core/geo';
import { scrapedEnd } from '../../events/date-range';

const EVENTBRITE_SOURCE = 'eventbrite';
// The old /india--bengaluru/all-events/ entry returned 405 on the runner.
// Eventbrite publishes Bangalore as the canonical city slug (16 Dec 2026).
const BASE = 'https://www.eventbrite.com/d/india--bangalore';

/**
 * The city directory and these six topics all added distinct Bengaluru listings
 * in the 16 Dec 2026 probe. Topic pages rank by relevance and overlap heavily.
 * Use scripts/probe-eventbrite-categories.ts to measure marginal coverage.
 */
export const EVENTBRITE_CATEGORIES = [
  'events',
  'technology--events',
  'business--events',
  'science-and-tech--events',
  'startup--events',
  'drone--events',
  'electronics--events',
] as const;

export function eventbriteBrowseUrl(category: string, page: number): string {
  return BASE + '/' + category + '/' + (page > 1 ? '?page=' + page : '');
}

export const EVENTBRITE_SOURCE_URL = eventbriteBrowseUrl(EVENTBRITE_CATEGORIES[0], 1);

// The organizer publishes a complete Bengaluru event with its own timestamp,
// venue city and canonical Eventbrite ticket link in schema.org. Read the
// organizer only, never the refused directory, a mirror or an arbitrary href.
const OUTGEEK_BENGALURU = 'https://outgeek.org/women-in-tech-bengaluru';
const TICKET = /^https:\/\/www\.eventbrite\.com\/e\/[\w-]+-tickets-\d+\/?$/i;

async function organizerTickets(): Promise<RawEvent[]> {
  const html = await fetchText(OUTGEEK_BENGALURU, { timeoutMs: 10000, retries: 1 });
  const events = rawEventsFromHtml(html, { baseUrl: OUTGEEK_BENGALURU, source: EVENTBRITE_SOURCE });
  return events.filter(event =>
    TICKET.test(event.sourceUrl) && event.applyLink === event.sourceUrl && event.sourceEventId === event.sourceUrl &&
    !event.dateOnlyStart && event.startDateTime.getTime() > Date.now() &&
    event.endDateTime && event.endDateTime > event.startDateTime && scrapedEnd(event.startDateTime, event.endDateTime) &&
    !event.soldOut &&
    event.rawFormat !== 'online' && isBengaluru(event) === true && !offCityReason(event)
  ).map(event => ({
    ...event,
    title: ticketTitle(event),
    // An organizer's InStock hint cannot reopen a sales-ended ticket.
    soldOut: undefined,
  }));
}

export async function scrapeEventbrite(maxPagesPerCategory = 6): Promise<ScrapeResult> {
  const startedAt = new Date();
  const result: ScrapeResult = {
    sourceId: 'eventbrite-bengaluru',
    label: 'Eventbrite — Bengaluru',
    events: [],
    errors: [],
    startedAt,
    durationMs: 0,
  };

  const byUrl = new Map<string, RawEvent>();
  let parsed = 0;

  let requested = false;
  categories: for (const category of EVENTBRITE_CATEGORIES) {
    // A category may start entirely with listings already on the city page.
    // Only a repeated page within this category means we have stopped advancing.
    const seenHere = new Set<string>();
    for (let page = 1; page <= maxPagesPerCategory; page++) {
      const url = eventbriteBrowseUrl(category, page);
      let html: string;
      try {
        if (requested) await new Promise(resolve => setTimeout(resolve, 600));
        requested = true;
        html = await fetchText(url, { timeoutMs: 25000, retries: 1 });
      } catch (err) {
        result.errors.push(`${category} p${page}: ${err instanceof Error ? err.message : String(err)}`);
        // A refusal on the public browse endpoint is different from the end of a category.
        // Keep any previous pages and wait until the next run before contacting the host.
        if (err instanceof HttpError && ([403, 405, 429].includes(err.status) || err.retryAfter)) break categories;
        break;
      }

      const events = rawEventsFromHtml(html, { baseUrl: url, source: EVENTBRITE_SOURCE })
        // The shared JSON-LD parser defaults a missing URL to the listing page.
        // A city directory cannot serve as an individual registration link.
        .filter(event => event.sourceUrl !== url);
      parsed += events.length;
      let added = 0;
      for (const event of events) {
        const key = rawOccurrenceKey(event);
        if (seenHere.has(key)) continue;
        seenHere.add(key);
        added++;
        // Eventbrite city pages sometimes bleed in nearby/online listings.
        const verdict = isBengaluru({
          venue: event.venue,
          address: event.address,
          city: event.city,
          lat: event.lat,
          lng: event.lng,
        });
        const isOnline = event.rawFormat === 'online';
        if (verdict === false) continue;
        if (verdict === null && !isOnline) continue;

        if (!byUrl.has(key)) byUrl.set(key, event);
      }

      // The city landing page repeats rotating recommendations even for ?page=2.
      // Topic pages explicitly advertise further pages. Never fetch an arbitrary href.
      if (added === 0 || page === maxPagesPerCategory || !/<link\b[^>]*\brel=["']next["']/i.test(html)) break;
    }
  }

  if (maxPagesPerCategory > 0 && !byUrl.size) {
    if (!result.errors.length) result.errors.push(parsed
      ? 'No Bengaluru listings found in Eventbrite directories'
      : 'No Eventbrite listings recognized across all category pages');
    // This is partial coverage. Keep the directory failure visible even
    // when an independent organizer has a usable occurrence.
    try {
      for (const event of await organizerTickets()) byUrl.set(rawOccurrenceKey(event), event);
    } catch (err) {
      result.errors.push('OutGeek calendar failed' + (err instanceof HttpError ? ' HTTP ' + err.status : ''));
    }
  }
  result.events = [...byUrl.values()];
  result.durationMs = Date.now() - startedAt.getTime();
  return result;
}
