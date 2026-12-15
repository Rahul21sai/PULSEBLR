// Generic schema.org JSON-LD Event extraction.
//
// This is the single highest-leverage parser in the codebase: recon proved that
// AllEvents.in, Eventbrite, Meetup (both event pages and city find pages), Luma
// event pages and company pages like postman.com/events all publish their events
// as JSON-LD `Event` nodes. One correct parser therefore unlocks many sources,
// and the universal adapter uses it to crack arbitrary company event pages.
//
// Everything here is defensive: schema.org allows almost every field to be a
// string, an object, or an array of either, and real sites use all three forms.

import { allEventsListingId } from './event-match';
import { RawEvent } from './types';
import { stripHtml, truncate, firstText, absoluteUrl } from './text';

/** Extract and parse every JSON-LD block on a page (tolerant of odd attributes). */
export function extractJsonLdBlocks(html: string): unknown[] {
  const blocks: unknown[] = [];
  const re = /<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const body = match[1].trim();
    if (!body) continue;
    try {
      blocks.push(JSON.parse(body));
    } catch {
      // Some sites emit JS-escaped or trailing-comma JSON. Try one cheap repair
      // (strip trailing commas) before giving up on the block.
      try {
        blocks.push(JSON.parse(body.replace(/,\s*([}\]])/g, '$1')));
      } catch {
        /* genuinely malformed — skip */
      }
    }
  }
  return blocks;
}

function typeIncludesEvent(value: unknown): boolean {
  if (typeof value === 'string') return /Event$/i.test(value) || value === 'Event';
  if (Array.isArray(value)) return value.some(typeIncludesEvent);
  return false;
}

/** Recursively collect every JSON-LD node whose @type is an Event variant. */
export function collectEventNodes(blocks: unknown[]): Record<string, unknown>[] {
  const found: Record<string, unknown>[] = [];
  const seen = new Set<unknown>();
  const stack: unknown[] = [...blocks];

  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    if (seen.has(node)) continue;
    seen.add(node);

    if (Array.isArray(node)) {
      for (const item of node) stack.push(item);
      continue;
    }

    const obj = node as Record<string, unknown>;
    if (typeIncludesEvent(obj['@type']) && (obj.name || obj.startDate)) {
      found.push(obj);
    }
    // Keep walking: @graph, itemListElement, subEvent all nest events.
    for (const value of Object.values(obj)) {
      if (value && typeof value === 'object') stack.push(value);
    }
  }

  return found;
}

/** Pull the first usable string out of a schema.org value that may be nested. */
function scalar(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const resolved = scalar(item);
      if (resolved) return resolved;
    }
    return undefined;
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return scalar(obj.name ?? obj['@id'] ?? obj.url ?? obj.text);
  }
  return undefined;
}

function numeric(value: unknown): number | undefined {
  const text = scalar(value);
  if (text === undefined) return undefined;
  // An offer such as "TBA" has no digits. Number('') would label it free.
  const digits = String(text).replace(/[^0-9.]/g, '');
  if (!digits) return undefined;
  const parsed = Number(digits);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Build a readable venue + address pair from schema.org `location`. */
function parseLocation(location: unknown): {
  venue?: string;
  address?: string;
  city?: string;
  lat?: number;
  lng?: number;
  isVirtual: boolean;
  onlineLink?: string;
} {
  const first = Array.isArray(location) ? location[0] : location;
  if (!first || typeof first !== 'object') {
    return { isVirtual: false, venue: scalar(location) };
  }

  const obj = first as Record<string, unknown>;
  const type = obj['@type'];
  const isVirtual =
    (typeof type === 'string' && /VirtualLocation/i.test(type)) ||
    (Array.isArray(type) && type.some(t => typeof t === 'string' && /VirtualLocation/i.test(t)));

  if (isVirtual) {
    return { isVirtual: true, onlineLink: scalar(obj.url) };
  }

  const venue = scalar(obj.name);
  let address: string | undefined;
  let city: string | undefined;

  const addr = obj.address;
  if (typeof addr === 'string') {
    address = addr.trim();
  } else if (addr && typeof addr === 'object') {
    const a = addr as Record<string, unknown>;
    city = scalar(a.addressLocality);
    address = [
      scalar(a.streetAddress),
      city,
      scalar(a.addressRegion),
      scalar(a.postalCode),
    ]
      .filter(Boolean)
      .join(', ') || undefined;
  }

  const geo = obj.geo as Record<string, unknown> | undefined;
  return {
    isVirtual: false,
    venue,
    address,
    city,
    lat: numeric(geo?.latitude),
    lng: numeric(geo?.longitude),
  };
}

// Accept a single monetary amount. Stripping all nondigits from a ticket label
// turns "TBA 2027" into a price and "$19.50" into rupees when the currency is absent.
function offerAmount(value: unknown, code?: string) {
  const text = scalar(value);
  if (!text) return;
  if (/^free$/i.test(text)) return { amount: 0, currency: code };
  const match = /^(?:(USD|US\$|\$|INR|₹|Rs\.?)\s*)?(\d+(?:,\d+)*(?:\.\d+)?)$/i.exec(text);
  if (!match) return;
  const amount = Number(match[2].replace(/,/g, ''));
  if (!Number.isFinite(amount)) return;
  const token = match[1]?.toUpperCase();
  let currency = code;
  if (token === '$') {
    if (code === 'INR') return;
    currency = code || 'USD';
  } else if (token) {
    currency = token.startsWith('US') ? 'USD' : 'INR';
  }
  if (code && currency !== code) return;
  return { amount, currency };
}

/** Extract price info from schema.org `offers`. */
function parseOffers(offers: unknown): {
  isFree?: boolean;
  price?: number;
  priceMax?: number;
  currency?: string;
  soldOut?: boolean;
} {
  const list = Array.isArray(offers) ? offers : offers ? [offers] : [];
  if (list.length === 0) return {};

  const prices: number[] = [];
  const currencies = new Set<string>();
  const availability: string[] = [];

  for (const offer of list) {
    if (!offer || typeof offer !== 'object') continue;
    const o = offer as Record<string, unknown>;
    const code = scalar(o.priceCurrency)?.toUpperCase();
    for (const value of [o.lowPrice ?? o.price, o.highPrice]) {
      const price = offerAmount(value, code);
      if (!price) continue;
      prices.push(price.amount);
      if (price.currency) currencies.add(price.currency);
    }
    availability.push(scalar(o.availability) ?? '');
  }

  const soldOut = availability.length > 0 && availability.every(value => /(?:^|\/)SoldOut$/i.test(value))
    ? true
    : availability.some(value => /(?:^|\/)(?:InStock|LimitedAvailability|PreSale)$/i.test(value))
      ? false
      : undefined;
  if (prices.length === 0) return { soldOut };

  const min = Math.min(...prices);
  const max = Math.max(...prices);
  // Do not mix totals across currencies. The organiser still confirms a paid tier.
  if (currencies.size > 1) return { isFree: max === 0, soldOut };
  return {
    isFree: max === 0,
    price: min > 0 ? min : undefined,
    priceMax: max > min ? max : undefined,
    currency: currencies.values().next().value,
    soldOut,
  };
}

/** Direct ticket URL from `offers`, which may be a single object or an array. */
function offerUrl(offers: unknown): string | undefined {
  const list = Array.isArray(offers) ? offers : offers ? [offers] : [];
  for (const offer of list) {
    if (offer && typeof offer === 'object') {
      const url = scalar((offer as Record<string, unknown>).url);
      if (url && !/(?:^|\/)SoldOut$/i.test(scalar((offer as Record<string, unknown>).availability) ?? '')) return url;
    }
  }
  return undefined;
}

/** Parse a schema.org date. Returns undefined for missing/unparseable values. */
function parseDate(value: unknown): Date | undefined {
  const text = scalar(value);
  if (!text) return undefined;
  // Keep the original storage anchor stable for occurrence keys. dateOnlyStart hides its clock.
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return new Date(`${text}T19:00:00+05:30`);
  }
  // A date-time with NO zone ("2027-04-26 10:00:00", as developersummit.com publishes) is a wall
  // time, and `new Date()` reads a zoneless wall time in the PROCESS's zone. So the stored instant
  // depended on the machine: 10:00 IST from a laptop in Bengaluru, 15:30 IST from the UTC GitHub
  // runner the daily cron uses. Measured on the live GIDS row: 2027-04-26T10:00:00Z, shown as
  // "15:30". Every event here is in Bengaluru, so the wall time is IST; pin it rather than let the
  // runner decide. Values carrying `Z` or an offset never match this and are unchanged.
  const zoneless = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)$/.exec(text);
  if (zoneless) {
    const pinned = new Date(`${zoneless[1]}T${zoneless[2]}+05:30`);
    return Number.isNaN(pinned.getTime()) ? undefined : pinned;
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

export interface JsonLdParseOptions {
  /** Page URL, used to absolutise relative links. */
  baseUrl: string;
  /** Source value stamped on each event. */
  source: string;
}

/**
 * Convert one JSON-LD Event node into a RawEvent.
 * Returns null when the node lacks the two fields we refuse to invent: a title
 * and a parseable start date.
 */
export function eventNodeToRawEvent(
  node: Record<string, unknown>,
  opts: JsonLdParseOptions
): RawEvent | null {
  const title = scalar(node.name);
  const startDateTime = parseDate(node.startDate);
  if (!title || !startDateTime) return null;

  const location = parseLocation(node.location);
  const offers = parseOffers(node.offers);
  const accessible = scalar(node.isAccessibleForFree)?.toLowerCase();
  const freeEntry = typeof node.isAccessibleForFree === 'boolean' ? node.isAccessibleForFree :
    accessible === 'true' ? true : accessible === 'false' ? false : undefined;
  const attendanceMode = scalar(node.eventAttendanceMode) || '';
  const isOnline = location.isVirtual || /Online/i.test(attendanceMode);
  const isHybrid = /Mixed/i.test(attendanceMode);

  const listingUrl = absoluteUrl(scalar(node.url), opts.baseUrl);
  const url = listingUrl || opts.baseUrl;
  const numericId = opts.source === 'allevents' && allEventsListingId(listingUrl);
  const image = absoluteUrl(scalar(node.image), opts.baseUrl);
  const descriptionRaw = scalar(node.description) || title;

  const status = scalar(node.eventStatus) || '';
  // Cancelled events are dropped by the caller via this flag on tags.
  const tags: string[] = [];
  if (/Cancelled/i.test(status)) tags.push('__cancelled');
  if (/Postponed/i.test(status)) tags.push('__postponed');

  return {
    title,
    description: truncate(stripHtml(descriptionRaw), 4000),
    sourceUrl: url,
    source: opts.source,
    sourceEventId: numericId ? `allevents:${numericId}` : absoluteUrl(scalar(node['@id']), opts.baseUrl) || listingUrl,
    organizer: scalar(node.organizer) ?? scalar(node.performer),
    venue: isOnline ? undefined : location.venue,
    address: isOnline ? undefined : location.address,
    city: location.city,
    lat: location.lat,
    lng: location.lng,
    onlineLink: isOnline || isHybrid ? location.onlineLink || url : undefined,
    startDateTime,
    dateOnlyStart: /^\d{4}-\d{2}-\d{2}$/.test(scalar(node.startDate) ?? ''),
    endDateTime: parseDate(node.endDate),
    imageUrl: image,
    isFree: offers.isFree ?? freeEntry,
    price: offers.price,
    priceMax: offers.priceMax,
    currency: offers.currency,
    soldOut: offers.soldOut,
    // JSON-LD has no "how many people are coming" field, only capacity. We leave
    // attendeeCount unset rather than conflating the two — the feed shows it as
    // social proof, and capacity would misrepresent an empty event as popular.
    capacity: numeric(node.maximumAttendeeCapacity),
    applyLink: firstText(offerUrl(node.offers), url),
    tags,
    rawFormat: isHybrid ? 'hybrid' : isOnline ? 'online' : 'offline',
  };
}

/** Extract every usable RawEvent from a page's JSON-LD. */
export function rawEventsFromHtml(html: string, opts: JsonLdParseOptions): RawEvent[] {
  const nodes = collectEventNodes(extractJsonLdBlocks(html));
  const events: RawEvent[] = [];
  for (const node of nodes) {
    const event = eventNodeToRawEvent(node, opts);
    if (event && !event.tags?.some(tag => tag === '__cancelled' || tag === '__postponed')) events.push(event);
  }
  // Some listing pages reuse the same URL or @id for every session.
  // Only an ID associated with a single occurrence can identify a reschedule.
  const occurrences = new Map<string, Set<string>>();
  for (const event of events) {
    if (!event.sourceEventId) continue;
    const slots = occurrences.get(event.sourceEventId) ?? new Set<string>();
    slots.add(JSON.stringify([event.title, +event.startDateTime]));
    occurrences.set(event.sourceEventId, slots);
  }
  for (const event of events) {
    if (event.sourceEventId && occurrences.get(event.sourceEventId)!.size > 1) {
      event.sourceEventId = undefined;
    }
  }
  return events;
}

/** Parse the Next.js `__NEXT_DATA__` payload, if the page has one. */
export function extractNextData(html: string): unknown | null {
  const match = html.match(
    /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/
  );
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}
