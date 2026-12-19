// RawEvent → NormalizedEvent.
//
// The normalizer's job is to turn whatever an adapter could scrape into a
// schema-valid document, and to do so WITHOUT inventing facts. The guiding rule
// throughout: a value the adapter actually observed always beats a value we could
// guess. Luma tells us `is_free` and the exact ticket price — that must never be
// overwritten by a keyword scan for the word "free" in the description, which was
// the old behaviour and mislabelled paid events as free.

import Event from '../models/Event';
import { scrapedEnd } from '../events/date-range';
import { RawEvent } from './core/types';
import { allEventsListingId, meetupEventUid } from './core/event-match';
import { resolveArea } from './core/geo';
import { slugify, truncate, stripHtml, decodeEntities } from './core/text';
import { tagEventsWithReport, TaggingInput, TaggingResult } from '../llm/tagger';
import { isTargetCompanyEvent, hasRecruiterMention } from '../helpers/phase6';
import { resolveCompanies } from '../companies/resolve';
import { connectionScore } from '../events/connection-score';
import { hasFoodFromPerks } from '../event-types';

export interface NormalizedEvent {
  title: string;
  description: string;
  source: string;
  sourceUrl: string;
  sourceEventId?: string;
  slug: string;
  organizer?: string;
  hostAvatarUrl?: string;
  category: string[];
  tags: string[];
  format: 'online' | 'offline' | 'hybrid';
  hasFood: 'yes' | 'no' | 'unknown';
  /** Controlled vocabularies; see `lib/event-types.ts`. Empty array = unknown. */
  audience: string[];
  perks: string[];
  /** `undefined` means NO EVIDENCE, not "ordinary" — `EVENT_TIERS` has no unknown member. */
  tier?: string;
  isFree: boolean | null;
  price?: number;
  priceMax?: number;
  currency?: string;
  soldOut?: boolean;
  venue?: string;
  address?: string;
  area?: string;
  city?: string;
  lat?: number;
  lng?: number;
  onlineLink?: string;
  imageUrl?: string;
  startDateTime: Date;
  /** True when the source published a calendar date without a start time. */
  dateOnlyStart?: boolean;
  endDateTime?: Date;
  timezone?: string;
  applyLink?: string;
  registrationDeadline?: Date;
  attendeeCount?: number;
  capacity?: number;
  dedupHash: string;
  clusterKey: string;
  lastSeenAt: Date;
  seenInSources: string[];
  isTechEvent: boolean;
  companies: string[];
  connectionScore: number;
  tagConfidence: number;
  isTargetCompany?: boolean;
  recruiterMentioned?: boolean;
}

/** A number next to a currency symbol could be prize money, funding or a sponsorship. */
function extractPriceFromText(text: string) {
  const match = text.match(/\b(?:tickets?|entry|registration|admission|participation|fees?|price|cost)(?:\s+(?:fees?|price|cost))?(?:\s+(?:is|from|at|of|starts? at))?\s*[:=-]?\s*(₹|Rs\.?|INR|USD|US\$)\s*(\d+(?:,\d+)*(?:\.\d{1,2})?)\b(?![.,]\d)/i);
  if (!match) return undefined;
  const price = Number(match[2].replace(/,/g, ''));
  if (!Number.isFinite(price) || price <= 0) return undefined;
  return { price, currency: /^US/i.test(match[1]) ? 'USD' : 'INR' };
}

/** Decide free/paid, trusting adapter data first. */
function resolvePricing(raw: RawEvent): {
  isFree: boolean | null;
  price?: number;
  priceMax?: number;
  currency?: string;
} {
  // 1. The adapter observed it. Believe it.
  if (raw.isFree === true || (raw.isFree === undefined && raw.price === 0 && !raw.priceMax)) {
    return { isFree: true, currency: raw.currency };
  }
  const price = raw.price != null && Number.isFinite(raw.price) && raw.price > 0 ? raw.price : undefined;
  if (raw.isFree === false || price !== undefined) {
    return {
      isFree: false,
      price,
      priceMax: raw.priceMax,
      currency: raw.currency || (price ? 'INR' : undefined),
    };
  }

  if (raw.isFree === null) return { isFree: null };

  // Store an explicit null so the schema default cannot turn a missing fee into a free ticket.
  const fee = extractPriceFromText(`${raw.title} ${raw.description}`);
  return fee ? { isFree: false, ...fee } : { isFree: null };
}

/** Resolve format, preferring the adapter's structured signal. */
function resolveFormat(raw: RawEvent, tagged: TaggingResult): 'online' | 'offline' | 'hybrid' {
  if (raw.rawFormat === 'online' || raw.rawFormat === 'offline' || raw.rawFormat === 'hybrid') {
    // Trust the adapter unless it said "offline" while giving us no venue at all
    // and the LLM saw clear online signals in the text.
    if (raw.rawFormat === 'offline' && !raw.venue && tagged.format === 'online') return 'online';
    return raw.rawFormat;
  }
  return tagged.format;
}

/** Build the tagger input for one raw event. */
function toTaggingInput(raw: RawEvent): TaggingInput {
  // Resolved once: `resolvePricing` is pure but not free, and it is read twice below.
  const pricing = resolvePricing(raw);
  return {
    title: decodeEntities(raw.title).trim(),
    description: stripHtml(raw.description || ''),
    sourceUrl: raw.sourceUrl,
    city: raw.city,
    startDateTime: raw.startDateTime,
    rawFormat: raw.rawFormat,
    soldOut: raw.soldOut,
    venue: raw.venue,
    onlineLink: raw.onlineLink,
    hints: [...(raw.rawCategory || []), ...(raw.tags || [])].filter(
      // Internal marker tags (kw:*, __cancelled) are plumbing, not signal.
      t => !t.startsWith('kw:') && !t.startsWith('__')
    ),
    /*
     * THE `tier` SIGNALS, WHICH THIS FUNCTION USED NOT TO PASS.
     *
     * `tier` is derived from venue class, host company, attendee count, the
     * `Conference` category and price, and only the first of those was reaching the
     * tagger — so an ingest-time verdict was strictly weaker than the backfill's,
     * which reads whole stored documents. Passing these closes most of that gap, and
     * every field stays optional on `TaggingInput` so a caller with less evidence
     * still works.
     *
     * `categories` IS DELIBERATELY NOT PASSED, and an earlier version of this comment
     * had it wrong. That field means categories in THIS APP'S taxonomy, which is the
     * tagger's own output and does not exist yet at this point in the pipeline —
     * `raw.rawCategory` holds the SOURCE's free-text labels, which are already folded
     * into `hints` above where the category matcher can use them. Passing them as
     * `categories` would have fed source strings to a rule that tests for the exact
     * value `Conference`. The tagger computes its own and feeds them to
     * `deriveCardMetadata` internally, so `tier`'s conference signal still works.
     */
    organizer: raw.organizer,
    attendeeCount: raw.attendeeCount,
    isFree: pricing.isFree ?? undefined,
    price: pricing.price,
  };
}

/** Apply a tagging result to a raw event, producing a storable document. */
function assemble(raw: RawEvent, tagged: TaggingResult): NormalizedEvent {
  const format = resolveFormat(raw, tagged);
  const pricing = resolvePricing(raw);

  const area =
    format === 'online'
      ? undefined
      : resolveArea({
          venue: raw.venue,
          address: raw.address,
          city: raw.city,
          lat: raw.lat,
          lng: raw.lng,
        });

  const title = decodeEntities(raw.title).trim();
  const description = truncate(stripHtml(raw.description || title), 6000) || title;

  // AllEvents can rename a listing and change its slug. The upstream ID plus start
  // identifies the occurrence, including when two scrapes insert it concurrently.
  const listingId = raw.source === 'allevents' && allEventsListingId(raw.sourceUrl);
  const dedupHash = listingId
    ? Event.generateDedupHash(`allevents:${listingId}`, raw.startDateTime, undefined, raw.source)
    : Event.generateDedupHash(title, raw.startDateTime, raw.venue, raw.source);
  const clusterKey = Event.generateClusterKey(title, raw.startDateTime);

  const companies = resolveCompanies({
    organizer: raw.organizer,
    title,
    description,
    tags: raw.tags,
    // A company's office in the venue field means that company is involved.
    venue: raw.venue,
  });

  // Public tags: drop the internal markers, keep organiser-supplied topics.
  const tags = [...new Set((raw.tags || []).filter(t => !t.startsWith('__') && !t.startsWith('kw:')))]
    .slice(0, 12);

  const hasFood = raw.rawHasFood === 'yes' ? 'yes' : (hasFoodFromPerks(tagged.perks) ?? tagged.hasFood);
  return {
    title,
    description,
    source: raw.source,
    sourceUrl: raw.sourceUrl,
    sourceEventId: meetupEventUid(raw) ?? raw.sourceEventId,
    slug: slugify(title) || 'event',
    organizer: raw.organizer?.trim(),
    hostAvatarUrl: raw.hostAvatarUrl,
    category: tagged.categories,
    tags,
    format,
    /*
     * UPGRADE-ONLY, and via the shared helper rather than a local rule.
     *
     * `hasFoodFromPerks` returns `'yes'` or `null`, where null means the perks are
     * SILENT about food — not that there is none. So it may only ever promote, never
     * contradict what the adapter or the tagger already said. Two shipped things read
     * `hasFood` (the feed filter and `connectionScore`'s bonus), which is why it
     * survives alongside `perks` instead of being replaced by it.
     */
    hasFood,
    isFree: pricing.isFree,
    price: pricing.price,
    priceMax: pricing.priceMax,
    currency: pricing.currency,
    soldOut: raw.soldOut,
    venue: raw.venue?.trim(),
    address: raw.address?.trim(),
    area,
    city: raw.city?.trim() || (area ? 'Bengaluru' : undefined),
    lat: raw.lat,
    lng: raw.lng,
    onlineLink: raw.onlineLink?.trim(),
    imageUrl: raw.imageUrl,
    startDateTime: raw.startDateTime,
    dateOnlyStart: raw.dateOnlyStart,
    endDateTime: raw.source === 'manual' ? raw.endDateTime : scrapedEnd(raw.startDateTime, raw.endDateTime),
    timezone: raw.timezone,
    applyLink: raw.applyLink?.trim() || raw.sourceUrl,
    registrationDeadline: raw.registrationDeadline,
    attendeeCount: raw.attendeeCount,
    capacity: raw.capacity,
    dedupHash,
    clusterKey,
    lastSeenAt: new Date(),
    seenInSources: [raw.source],
    isTechEvent: tagged.isTechEvent,
    /*
     * CARD METADATA AT INGEST. Without these three lines the backfill script was the
     * ONLY writer, so every scrape produced rows with no audience, perks or tier and
     * the facets would drift empty again between manual runs.
     *
     * `tier` may legitimately be `undefined` — `EVENT_TIERS` has no `unknown` member,
     * so absence is the only way to say "nothing here tells me", and defaulting the
     * silent case to `community` would assert that a District comedy show is a
     * community engineering gathering. Mongoose omits an undefined path, which is
     * exactly the storage shape wanted.
     */
    audience: tagged.audience,
    perks: tagged.perks,
    tier: format === 'online' && tagged.tier === 'flagship' ? undefined : tagged.tier,
    companies,
    // Derived last, because it depends on the resolved format/companies/food above.
    connectionScore: connectionScore({
      format,
      hasFood,
      attendeeCount: raw.attendeeCount,
      capacity: raw.capacity,
      category: tagged.categories,
      companies,
      organizer: raw.organizer,
      title,
      isFree: pricing.isFree,
      price: pricing.price,
    }),
    tagConfidence: tagged.confidence,
    isTargetCompany: isTargetCompanyEvent(raw.organizer, raw.description),
    recruiterMentioned: hasRecruiterMention(raw.description),
  };
}

/**
 * Normalize a batch of raw events, tagging them in bulk.
 *
 * Keep provider counts with this batch. A fast run must never change tagging
 * for a simultaneous or later request in the same process.
 */
export async function normalizeWithReport(rawEvents: RawEvent[], skipLlm = false) {
  const { results, summary } = await tagEventsWithReport(rawEvents.map(toTaggingInput), { skipLlm });
  return { events: rawEvents.map((raw, index) => assemble(raw, results[index])), summary };
}

export async function normalizeEvents(rawEvents: RawEvent[]): Promise<NormalizedEvent[]> {
  return (await normalizeWithReport(rawEvents)).events;
}

/** Normalize one event (used by the manual add-event path). */
export async function normalizeEvent(raw: RawEvent): Promise<NormalizedEvent> {
  const [normalized] = await normalizeEvents([raw]);
  return normalized;
}
