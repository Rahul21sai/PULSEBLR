import { reviewedRejection } from './core/reviewed-listings';
import connectDB from '../mongodb';
import Event, { IEvent } from '../models/Event';
import Source from '../models/Source';
import { NormalizedEvent } from './normalizer';
import { conferenceEnd, reviewedEditionFor, sameOrganizerOccurrence } from './adapters/reviewed-events';
import { resolveCompanies } from '../companies/resolve';
import { connectionScore } from '../events/connection-score';
import { technicalSeries } from '../llm/technical-series';
import { cancelledGidsEdition } from '../events/withdrawn-editions';
import { offTopicReason } from '../events/off-topic';
import {
  NEAR_TWIN_QUERY_WINDOW_MS,
  isDateOnlyStart,
  istDayGap,
  meetupEventUid,
  pickNearTwin,
  preciseTimingUpgrade,
} from './core/event-match';
// The ONE definition of who may see which event, shared with the feed rather than re-stated here.
// `lib/events/query.ts` imports nothing, so this cannot create a cycle.
import { scrapedEnd } from '../events/date-range';
import { availableRegistrationFilter } from '../events/registration';
import { buildEventFilter } from '../events/query';
import { Types } from 'mongoose';
import { decodeEntities } from './core/text';
import type { MatchSighting } from './core/event-match';

export interface IngestionResult {
  total: number;
  inserted: number;
  /** Existing documents whose fields we improved. */
  updated: number;
  /** Same-source repeats that needed no change. */
  duplicates: number;
  /** Collapsed because another source already had the same event. */
  crossSourceMerged: number;
  errors: number;
  errorDetails: string[];
}

export interface SourceHealth {
  eventCount: number;
  error?: string;
  /** A failed request says nothing about the number of events on the calendar. */
  fetchFailed?: boolean;
}

/**
 * Most categories any event may carry. Matches what the tagger emits, so a
 * document with more than this can only be a leftover from an earlier merge rule.
 */
const MAX_CATEGORIES = 3;

/** The subset of a Source document the digest reports on. */
export interface UnhealthySource {
  name: string;
  url?: string;
  lastError?: string;
  consecutiveEmptyScrapes: number;
  lastEventCount?: number;
}

/**
 * Update or create a source record, recording scrape health so silent breakage
 * becomes observable (and shows up in the daily digest):
 *  - lastEventCount           events this source returned this run
 *  - consecutiveEmptyScrapes  rises only on a successful empty fetch, resets on a yield
 *  - lastError / lastErrorAt  most recent failure, cleared on a clean scrape
 *
 * The caller aggregates failed writes, skips pruning and marks the run failed.
 */
export async function updateSource(
  name: string,
  type: string,
  url: string,
  health?: SourceHealth
): Promise<boolean> {
  try {
    await connectDB();

    // Match the discovery upsert's unique index. Older unkeyed health
    // records can share a URL, and an admin can change the display name.
    const meetup = /^https:\/\/www\.meetup\.com\/([\w-]+)\/$/.exec(url);
    const luma = /^https:\/\/luma\.com\/calendar\/([\w-]+)$/.exec(url);
    const identity = meetup && meetup[1] !== 'find'
      ? { kind: 'meetup-group', handle: meetup[1] }
      : luma ? { kind: 'luma-calendar', handle: luma[1] } : { name, url };
    const update: Record<string, unknown> = {
      type,
      url,
      // lastErrorAt records failed attempts. Advancing lastScrapedAt on a
      // 503 would restart a quiet calendar's entire 7- or 30-day wait.
      ...(!health?.fetchFailed ? { lastScrapedAt: new Date() } : {}),
      $setOnInsert: {
        name, enabled: true, scrapeFrequency: 'daily',
      },
    };

    if (health) {
      // Retain the previous yield and empty streak during outages. One
      // atomic write also avoids a read and a lost increment on concurrent runs.
      if (!health.fetchFailed) {
        update.lastEventCount = health.eventCount;
        if (health.eventCount > 0) update.consecutiveEmptyScrapes = 0;
        else update.$inc = { consecutiveEmptyScrapes: 1 };
      }

      if (health.error) {
        update.lastError = health.error.slice(0, 500);
        update.lastErrorAt = new Date();
      } else {
        update.$unset = { lastError: 1, lastErrorAt: 1 };
      }
    }

    await Source.findOneAndUpdate(identity, update, {
      upsert: true,
      returnDocument: 'after',
    });
    return true;
  } catch {
    // The pipeline reports a count without logging database error bodies.
    return false;
  }
}

/**
 * Fields that a later sighting is allowed to fill in or improve.
 *
 * Merge policy: never blank out a value we already have, and only overwrite when
 * the incoming value is strictly better. This is what makes multi-source coverage
 * additive — Meetup's ICS has the date but no image, Meetup's find page has the
 * image, Luma has guest counts. Whichever arrives second must upgrade the record
 * rather than clobber it.
 */
/**
 * Every ingestion lookup is restricted to SCRAPED documents.
 *
 * `$exists: false` rather than `null`: the ~1500 documents that predate ownership have no
 * `createdByUserId` key at all, and they are exactly the rows ingestion must still match.
 *
 * Spread into each of the four `findOne` filters rather than applied afterwards, so a lookup that
 * forgets it is a visible omission at the call site rather than a missing line somewhere else.
 */
const SCRAPED_ONLY = {
  source: { $ne: 'manual' },
  createdByUserId: { $exists: false },
  $or: [{ visibility: 'public' as const }, { visibility: { $exists: false } }],
};

function meetupIdentity(uid: string, url: string) {
  // Earlier city searches stored the event URL as the ID. A different
  // native UID at that URL may be an explicit recurring instance.
  const base = url.split('?')[0].replace(/\/$/, '');
  const aliases = [base, base + '/', url];
  return { supersededBy: null, $and: [{ $or: [
    { sourceEventId: uid },
    { sourceUrl: { $in: aliases }, sourceEventId: { $in: [null, ...aliases] } },
  ] }] };
}

function legacyBevyId(id?: string): string | undefined {
  const numeric = /^bevy:[a-z0-9.-]+:(\d+)$/.exec(id ?? '')?.[1];
  return numeric && 'bevy-' + numeric;
}

function bevyIdentity(sourceEventId: string, sourceUrl: string) {
  const legacy = legacyBevyId(sourceEventId);
  if (!legacy) return { sourceEventId, sourceUrl };
  // Keep the existing public/legacy-visibility $or intact.
  return { $and: [{ $or: [{ sourceEventId }, { sourceEventId: legacy, sourceUrl }] }] };
}

function mergeInto(existing: IEvent, incoming: NormalizedEvent): boolean {
  /**
   * A SCRAPE MAY NEVER MERGE INTO A HAND-ENTERED EVENT. Refuse before touching a single field.
   *
   * The four lookups below all exclude owned documents, and `clusterKey` is namespaced by owner so
   * an owned row cannot even enter a scraped cluster (see `Event.generateClusterKey`). This is the
   * third layer, and it is here because the failure is SILENT and expensive: `mergeInto` would
   * overwrite the user's description, fill their venue and address, REPLACE their categories and
   * `isTechEvent` whenever the incoming `tagConfidence` is higher, and refresh `lastSeenAt` — after
   * which `Event.create()` is never reached, the real public event never gets a document of its own,
   * and the run counts the whole thing as a successful merge.
   *
   * If the user's row was private, the entire city loses that event from the feed and the scrape
   * reports no error at all. A guard at the one function every path funnels through means a fifth
   * lookup written next year cannot reintroduce that.
   */
  if (existing.createdByUserId || existing.source === 'manual') return false;

  // Check the primary source before a cross-post can replace its description.
  const storedExclusion = offTopicReason(existing);
  let changed = false;

  // The platform ID belongs to the primary source, even when another source enriches the card.
  const legacyBevy = incoming.source === 'bevy' && existing.sourceUrl === incoming.sourceUrl &&
    existing.sourceEventId === legacyBevyId(incoming.sourceEventId);
  if (existing.source === incoming.source && incoming.sourceEventId !== existing.sourceEventId &&
      incoming.sourceEventId && (!existing.sourceEventId || incoming.source === 'allevents' || legacyBevy ||
        meetupEventUid(existing) === incoming.sourceEventId)) {
    existing.sourceEventId = incoming.sourceEventId;
    changed = true;
  }
  const cleanTitle = decodeEntities(existing.title);
  if (cleanTitle !== existing.title) {
    existing.title = cleanTitle;
    changed = true;
  }

  // A date-only start (developers.events: a DATE stored as UTC midnight, shown as "05:30") is
  // replaced by a precise start from another source on the SAME IST day — never the reverse, and
  // never across days. The keys are left alone: the IST day is unchanged, so `clusterKey` still
  // holds, and `dedupHash` is the first sighting's identity, which its next re-scrape must match.
  const timing = preciseTimingUpgrade(existing, incoming);
  if (timing) {
    existing.startDateTime = timing.startDateTime;
    existing.dateOnlyStart = false;
    existing.endDateTime = timing.endDateTime;
    changed = true;
  }

  const sameListing = existing.source === incoming.source &&
    (existing.sourceUrl === incoming.sourceUrl ||
      (!!incoming.sourceEventId && existing.sourceEventId === incoming.sourceEventId));
  // End-only corrections have the same dedup hash. Another listing may fill
  // a missing end only when it describes the exact same start instant.
  const priorEnd = scrapedEnd(existing.startDateTime, existing.endDateTime);
  const losesPrecision = incoming.dateOnlyStart && existing.dateOnlyStart === false;
  const reportedEnd = !losesPrecision && +incoming.startDateTime === +existing.startDateTime
    ? scrapedEnd(existing.startDateTime, incoming.endDateTime)
    : undefined;
  const end = sameListing ? reportedEnd ?? priorEnd : priorEnd ?? reportedEnd;
  if (end?.getTime() !== existing.endDateTime?.getTime()) {
    existing.endDateTime = end;
    changed = true;
  }

  // A re-scrape can recover precision lost before this field existed. A verified
  // exact time from another source takes precedence over a date-only re-sighting.
  if (existing.dateOnlyStart === undefined && existing.source === incoming.source &&
      +existing.startDateTime === +incoming.startDateTime && incoming.dateOnlyStart !== undefined) {
    existing.dateOnlyStart = incoming.dateOnlyStart;
    changed = true;
  }

  const fillIfEmpty: Array<keyof NormalizedEvent & keyof IEvent> = [
    'imageUrl', 'venue', 'address', 'area', 'city', 'organizer', 'hostAvatarUrl',
    'onlineLink', 'applyLink', 'timezone', 'slug',
  ];
  for (const field of fillIfEmpty) {
    const next = incoming[field];
    if (next !== undefined && next !== null && next !== '' && !existing[field]) {
      (existing as unknown as Record<string, unknown>)[field] = next;
      changed = true;
    }
  }

  const numericFillIfEmpty: Array<keyof NormalizedEvent & keyof IEvent> = [
    'lat', 'lng', 'registrationDeadline', 'capacity',
  ];
  for (const field of numericFillIfEmpty) {
    const next = incoming[field];
    if (next !== undefined && next !== null && existing[field] === undefined) {
      (existing as unknown as Record<string, unknown>)[field] = next;
      changed = true;
    }
  }

  // A longer description is a better description (title-placeholder → real copy).
  if (incoming.description.length > existing.description.length + 20) {
    existing.description = incoming.description;
    changed = true;
  }

  // Attendee counts only ever grow; take the max so a stale low read can't undo a
  // higher one recorded earlier in the same day.
  if (
    incoming.attendeeCount !== undefined &&
    incoming.attendeeCount > (existing.attendeeCount ?? -1)
  ) {
    existing.attendeeCount = incoming.attendeeCount;
    changed = true;
  }

  if (existing.source === incoming.source && incoming.registrationDeadline &&
      +incoming.registrationDeadline !== +(existing.registrationDeadline ?? 0)) {
    existing.registrationDeadline = incoming.registrationDeadline;
    changed = true;
  }

  // Sold-out is sticky-forward: it can flip either way as tickets release.
  // Availability belongs to the registration link, not to every ticket channel.
  // A directory's default "available" must not reopen an event whose
  // own ticket page is closed. A fresh detail check can still reopen it.
  if (sameListing && incoming.soldOut !== undefined && incoming.soldOut !== existing.soldOut &&
      !(existing.registrationCheckedAt && existing.soldOut && !incoming.soldOut)) {
    existing.soldOut = incoming.soldOut;
    changed = true;
  }

  // A price and its currency are one observation. A cross-post must not relabel
  // a stored USD amount as INR or supply an amount under a stale currency.
  if (incoming.price !== undefined && existing.price == null) {
    existing.price = incoming.price;
    existing.priceMax = incoming.priceMax;
    existing.currency = incoming.currency;
    existing.isFree = false;
    changed = true;
  } else if (existing.price == null && incoming.isFree != null &&
      (existing.isFree == null || (existing.isFree && !incoming.isFree))) {
    existing.isFree = incoming.isFree;
    existing.currency = incoming.currency;
    changed = true;
  }

  // ── Taxonomy merge, gated on tagging confidence ───────────────────────────
  //
  // Observed failure: a `--no-llm` run merged KEYWORD categories into events that
  // already had good LLM tags, and because the merge was a blind union, the vague
  // keyword buckets stuck permanently (Networking/Meetup jumped from 114 to 202
  // events). Union is right for equally-trustworthy passes and wrong when one pass
  // knows less than the other, so confidence decides:
  //
  //   incoming > existing  → replace (the better pass wins outright)
  //   incoming ≈ existing  → union, capped at 3
  //   incoming < existing  → keep what we have
  //
  const existingConfidence = existing.tagConfidence ?? 0.6;
  const incomingConfidence = incoming.tagConfidence ?? 0.6;
  const EPSILON = 0.05;

  // Replaying a corrected reviewed edition or the publisher's own listing can
  // repair an earlier keyword pass at the same confidence. A near twin cannot
  // supply this authority, and a fallback must not erase a better model pass.
  // Older Bevy runs mistook a configured virtual provider for attendance
  // mode. Repair the affected listing from its own published edition.
  if (sameListing && incoming.source === 'bevy' && incoming.venue &&
      incoming.format !== 'online' && existing.format !== incoming.format) {
    existing.format = incoming.format;
    if (existing.onlineLink === existing.sourceUrl && incoming.format === 'offline') existing.onlineLink = undefined;
    existing.dedupHash = incoming.dedupHash;
    changed = true;
  }
  const reviewed = incoming.source === 'company' && incoming.sourceEventId?.startsWith('reviewed:');
  const series = technicalSeries({ ...incoming, rawFormat: incoming.format });
  const publisher = series === 'flagship' || series === 'community';
  const refresh = sameListing && incomingConfidence >= existingConfidence - EPSILON;
  if (refresh && existing.tier !== 'advert' && existing.tier !== incoming.tier &&
      (reviewed || publisher || incoming.tier === 'advert' ||
        (series === 'excluded' && existing.tier === 'flagship'))) {
    existing.tier = incoming.tier;
    changed = true;
  }
  if (incomingConfidence > existingConfidence + EPSILON || (refresh && (reviewed || publisher))) {
    if (existing.category.join('|') !== incoming.category.join('|')) {
      existing.category = incoming.category;
      changed = true;
    }
    if (existing.isTechEvent !== incoming.isTechEvent) {
      existing.isTechEvent = incoming.isTechEvent;
      changed = true;
    }
    existing.tagConfidence = Math.max(existingConfidence, incomingConfidence);
  } else if (incomingConfidence >= existingConfidence - EPSILON) {
    const mergedCategories = [
      ...new Set([...existing.category, ...incoming.category]),
    ].slice(0, MAX_CATEGORIES);
    if (mergedCategories.length !== existing.category.length) {
      existing.category = mergedCategories;
      changed = true;
    }
  }
  // Lower confidence: leave category / isTechEvent / tagConfidence untouched.

  // Recheck the stored listing after confidence-based merging. A high-confidence
  // old tag must not keep a holiday or a coaching advert in the tech directory.
  // A second source alone cannot veto the primary listing.
  if ((existing.isTechEvent || existing.tier === 'flagship') &&
      (cancelledGidsEdition(existing) || storedExclusion || (sameListing && offTopicReason(incoming)))) {
    existing.isTechEvent = false;
    if (existing.tier === 'flagship') existing.tier = undefined;
    changed = true;
  }

  // Unconditional cap. The confidence gate above deliberately skips the category
  // branch when the incoming pass knows less — which also meant a legacy document
  // carrying 4+ categories (from before the union was capped) could never be
  // trimmed, because every subsequent low-confidence sighting left it alone.
  // Enforcing the invariant here makes it hold regardless of which branch ran.
  if (existing.category.length > MAX_CATEGORIES) {
    existing.category = existing.category.slice(0, MAX_CATEGORIES);
    changed = true;
  }

  const mergedTags = [...new Set([...(existing.tags || []), ...incoming.tags])].slice(0, 12);
  if (mergedTags.length !== (existing.tags || []).length) {
    existing.tags = mergedTags;
    changed = true;
  }

  /*
   * Companies are RECOMPUTED from the merged document, not unioned into it.
   *
   * They used to union, on the reasoning that "a second source naming a co-host is new
   * information, and the resolver only emits names it could actually justify". The first half is
   * true. The second half is only true AT THE MOMENT OF WRITING, and union is forever:
   *
   *   · enrichment REPLACES descriptions on most runs (Meetup's ICS carries none at all), so a
   *     name justified by text that no longer exists survives permanently;
   *   · tightening a registry entry's `strength` from distinctive to ambiguous — which is the
   *     documented remedy for a false positive — cannot undo the rows it already produced.
   *
   * Measured: `Docker` was attributed to "Meetup new people/seekers of SriVidya Tradition",
   * hosted by "srividya personal spiritua", with the string "docker" appearing in NO field of the
   * document (scripts/diag-company-leak.ts). Exactly the harm `strength` exists to prevent, from a
   * direction `strength` cannot defend against.
   *
   * Recomputing is the right shape because `companies` is PURELY DERIVED from fields on this same
   * document, and resolveCompanies() is local and cheap — no network, no LLM. That makes the field
   * self-correcting: it follows the text and the registry instead of accumulating history. It is
   * also what scripts/backfill-companies.ts already does, so ingest and the backfill now agree
   * rather than the backfill existing to clean up after ingest.
   *
   * Co-hosts are NOT lost: the merge above has already taken the best organizer, title, venue and
   * tags from both sightings, so the resolver sees strictly more evidence than either source did
   * alone. What is dropped is only what the merged text can no longer justify.
   */
  const recomputed = resolveCompanies({
    organizer: existing.organizer,
    title: existing.title,
    venue: existing.venue,
    tags: existing.tags,
  }).slice(0, 6);
  const previous = (existing.companies || []).join('|');
  if (recomputed.join('|') !== previous) {
    existing.companies = recomputed;
    changed = true;
  }

  // Provenance: record every platform that reported this event.
  const sources = [...new Set([...(existing.seenInSources || []), ...incoming.seenInSources])];
  if (sources.length !== (existing.seenInSources || []).length) {
    existing.seenInSources = sources;
    changed = true;
  }

  // Food/format only upgrade away from the "don't know" value.
  if (existing.hasFood === 'unknown' && incoming.hasFood !== 'unknown') {
    existing.hasFood = incoming.hasFood;
    changed = true;
  }

  const score = connectionScore(existing);
  if (existing.connectionScore !== score) {
    existing.connectionScore = score;
    changed = true;
  }

  return changed;
}

/**
 * Ingest normalized events.
 *
 * Three-way match per event:
 *   1. dedupHash    — the exact same listing from the same source → merge/refresh.
 *   2. sourceEventId — same platform id but the organiser edited title/time →
 *                      update in place instead of creating a ghost duplicate.
 *   3. A matching occurrence in the surrounding date window, checked against title,
 *      location, timing and source identity (including legacy stored titles).
 * No match ⇒ insert.
 */
export async function ingestEvents(events: NormalizedEvent[]): Promise<IngestionResult> {
  await connectDB();

  const result: IngestionResult = {
    total: events.length,
    inserted: 0,
    updated: 0,
    duplicates: 0,
    crossSourceMerged: 0,
    errors: 0,
    errorDetails: [],
  };

  for (const input of events) {
    try {
      if (!Number.isFinite(input.startDateTime?.getTime())) throw new Error('Invalid event start');
      if (reviewedRejection(input)) {
        result.duplicates++;
        continue;
      }
      const event = { ...input, endDateTime: scrapedEnd(input.startDateTime, conferenceEnd(input) ?? input.endDateTime) };
      const reviewed = event.source === 'company' && !!event.sourceEventId?.startsWith('reviewed:');
      let editionId = reviewed ? event.sourceEventId : reviewedEditionFor(event);
      let existing = await Event.findOne({ ...SCRAPED_ONLY, dedupHash: event.dedupHash });
      let matchedBy: 'hash' | 'sourceId' | 'occurrence' | null = existing ? 'hash' : null;

      const meetupUid = meetupEventUid(event);
      if (!existing && event.sourceEventId) {
        existing = await Event.findOne({
          ...SCRAPED_ONLY,
          source: event.source,
          // Before tenant-qualified IDs, all Bevy tenants used bevy-N.
          // Recover an old ID only at the identical organizer URL.
          ...(event.source === 'bevy' ? bevyIdentity(event.sourceEventId, event.sourceUrl)
            : meetupUid ? meetupIdentity(meetupUid, event.sourceUrl)
            : { sourceEventId: event.sourceEventId }),
          // A ticketing page may reuse its URL across performances. Platform-native
          // single-event IDs (e.g. Meetup UID, Luma api_id) still support reschedules.
          ...(!meetupUid && /^(?:https?:|allevents:)/i.test(event.sourceEventId) ? { startDateTime: event.startDateTime } : {}),
        });
        if (existing) matchedBy = 'sourceId';
      }

      if (!existing && editionId) {
        const bound = await Event.findOne({ ...SCRAPED_ONLY, reviewedEditionId: editionId });
        if (bound && (reviewed || bound.sourceEventId === editionId)) {
          existing = bound;
          if (reviewed && bound.sourceEventId === editionId) matchedBy = 'sourceId';
        } else if (bound) {
          // A different native identity cannot take over the first one's review ID.
          editionId = undefined;
        }
      }
      if (!existing && reviewed) {
        const base = event.sourceUrl.replace(/\/$/, '');
        const start = +event.startDateTime;
        const matches = await Event.find({
          ...SCRAPED_ONLY, sourceUrl: { $in: [base, base + '/'] },
          startDateTime: { $gte: new Date(start - 86400000), $lte: new Date(start + 86400000) },
        });
        const compatible = matches.filter(candidate => sameOrganizerOccurrence(candidate, event));
        if (compatible.length > 1) {
          result.errorDetails.push('Ambiguous live organizer listing: ' + event.sourceUrl);
          result.errors++;
          continue;
        }
        existing = compatible[0] ?? null;
      }

      if (!existing) {
        // A cluster key alone can cover multiple performances. Look for a compatible sighting: same title once the edition year is
        // ignored, and — only when one side is date-only — up to one IST day apart. The predicate
        // and every case it must refuse live in `core/event-match.ts` (tests/event-match.test.ts).
        // Lean + narrow projection first, full document only for the winner: this runs for every
        // event the corpus has never seen, and a 4-day window holds ~100 Bengaluru rows.
        const start = +event.startDateTime;
        const candidates = await Event.find({
          ...SCRAPED_ONLY,
          startDateTime: {
            $gte: new Date(start - NEAR_TWIN_QUERY_WINDOW_MS),
            $lte: new Date(start + NEAR_TWIN_QUERY_WINDOW_MS),
          },
        })
          .select('_id title startDateTime dateOnlyStart source city venue sourceUrl sourceEventId deletedAt supersededBy' +
            (event.source === 'eventbrite' && event.dateOnlyStart ? ' description' : ''))
          .lean<Array<MatchSighting & { _id: Types.ObjectId }>>();
        const twin = pickNearTwin(event, candidates);
        if (twin) {
          existing = await Event.findOne({ ...SCRAPED_ONLY, _id: twin._id });
          if (existing) matchedBy = 'occurrence';
        }
      }

      if (existing?.deletedAt || existing?.supersededBy) {
        // Keep removed and confirmed duplicate records for saved links. A repeat
        // of the old listing must never promote it or overwrite the chosen edition.
        result.duplicates++;
        continue;
      }

      if (existing) {
        const wasReviewed = existing.source === 'company' && !!existing.sourceEventId?.startsWith('reviewed:');
        if (reviewed && !wasReviewed) {
          // A static review supplies gaps in coverage. Its replay cannot undo
          // a live reschedule, replace a platform ID or refresh stale sightings.
          if (!existing.reviewedEditionId) {
            existing.reviewedEditionId = editionId;
            await existing.save();
            result.crossSourceMerged++;
          } else result.duplicates++;
          continue;
        }
        if (wasReviewed && !reviewed) {
          // Preserve the document ID for tracker and people references. Keep
          // the review ID only as an alias for later fallback runs.
          existing.reviewedEditionId = existing.sourceEventId;
          existing.source = event.source;
          existing.sourceEventId = event.sourceEventId;
          existing.sourceUrl = event.sourceUrl;
          existing.title = event.title;
          const sameDay = istDayGap(existing.startDateTime, event.startDateTime) === 0;
          if (!sameDay || !isDateOnlyStart(event.source, event.startDateTime, event.dateOnlyStart) ||
              existing.dateOnlyStart) {
            if (+existing.startDateTime !== +event.startDateTime) existing.endDateTime = event.endDateTime;
            existing.startDateTime = event.startDateTime;
            existing.dateOnlyStart = event.dateOnlyStart;
          }
          if (event.venue) existing.venue = event.venue;
          if (event.applyLink) existing.applyLink = event.applyLink;
          existing.isFree = event.isFree;
          existing.dedupHash = event.dedupHash;
          existing.clusterKey = event.clusterKey;
          matchedBy = 'occurrence';
        }
        const sameReview = wasReviewed && reviewed && event.sourceEventId === existing.sourceEventId;
        if (sameReview) {
          existing.sourceUrl = event.sourceUrl;
          existing.applyLink = event.applyLink;
          existing.venue = event.venue;
          existing.organizer = event.organizer;
          existing.description = event.description;
          if (+existing.startDateTime === +event.startDateTime) existing.endDateTime = event.endDateTime;
        }

        // A source-id match means the organiser edited the listing; the incoming
        // title/time must be applied before recomputing companies and score.
        if (matchedBy === 'sourceId' || sameReview || (matchedBy === 'hash' && event.source === 'allevents' && event.sourceEventId?.startsWith('allevents:'))) {
          // A date-only re-sighting must not undo a precise time a merge already adopted for the
          // same IST day — that would put "05:30" back on a card that had its real start.
          const keepsUpgradedTime =
            isDateOnlyStart(event.source, event.startDateTime, event.dateOnlyStart) &&
            !isDateOnlyStart(existing.source, existing.startDateTime, existing.dateOnlyStart) &&
            istDayGap(existing.startDateTime, event.startDateTime) === 0;
          const timeMoved = +existing.startDateTime !== +event.startDateTime && !keepsUpgradedTime;
          if (existing.title !== event.title || timeMoved) {
            existing.title = event.title;
            if (timeMoved) {
              existing.startDateTime = event.startDateTime;
              existing.dateOnlyStart = event.dateOnlyStart;
              if (existing.registrationCheckedAt) {
                existing.registrationState = undefined;
                existing.registrationCheckedAt = undefined;
                existing.soldOut = event.soldOut ?? false;
              }
              // A new schedule replaces the whole pair, even when the source omits the new end.
              existing.endDateTime = event.endDateTime;
            }
            existing.dedupHash = event.dedupHash;
            existing.clusterKey = event.clusterKey;
          }
        }

        const changed = mergeInto(existing, event) || existing.isModified();
        existing.lastSeenAt = new Date();
        await existing.save();

        // Count a cluster match as a cross-source merge whether or not it also
        // changed fields. Reporting it as a plain "update" hid the dedup entirely
        // — the first run showed "0 merged" while genuinely collapsing duplicates.
        if ((wasReviewed && !reviewed) || (matchedBy === 'occurrence' && existing.source !== event.source)) result.crossSourceMerged++;
        else if (changed) result.updated++;
        else result.duplicates++;

        continue;
      }

      await Event.create(editionId ? { ...event, reviewedEditionId: editionId } : event);
      result.inserted++;
    } catch (error: unknown) {
      const err = error as { code?: number; message?: string };
      // A duplicate-key race means another path already inserted it — benign.
      if (err.code === 11000) {
        result.duplicates++;
        continue;
      }
      result.errors++;
      const message = `Failed to ingest "${input.title}": ${err.message || String(error)}`;
      result.errorDetails.push(message);
      console.error(message);
    }
  }

  return result;
}

/**
 * Events created since a date — used by the daily digest.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * `viewerId` IS REQUIRED AND FIRST, for the reason `visibilityClause()` spells out: an optional
 * viewer parameter fails OPEN, so forgetting it at one call site leaks every user's private events
 * in that one response. Making it required and positional means the type checker refuses the
 * mistake rather than the reviewer having to catch it.
 *
 * This function had NO visibility filter at all. §12 added `visibility: 'private' | 'pending'`
 * and every feed read path went through `buildEventFilter`, but these two digest queries do not —
 * they hand-roll their own `Event.find()`. So `GET /api/notifications/send-digest`, which is only
 * `requireUser()`, returned every event ANY user had created in the last 24 hours, private and
 * pending included, with title, venue, description and `createdByUserId`, to any signed-in Google
 * account. No id guessing and no parameters needed.
 *
 * The lesson generalises: when a field like `visibility` is introduced, the audit has to cover
 * every `Event.find()` in the tree, not just the ones behind the shared builder. Aggregates and
 * one-off queries are where it was missed here and in `/api/events/calendar`.
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 *
 * `.lean()` returns plain objects rather than hydrated documents, so the cast is
 * the accurate description of what callers get: the same fields, no methods.
 */
export async function getNewEventsSince(viewerId: string | null, since: Date): Promise<IEvent[]> {
  await connectDB();
  return Event.find({
    $and: [
      buildEventFilter({ includeOngoing: true }, viewerId),
      availableRegistrationFilter(new Date()),
      { createdAt: { $gte: since } },
    ],
  })
    .sort({ createdAt: -1 })
    .lean() as unknown as Promise<IEvent[]>;
}

/**
 * Events whose registration deadline is approaching.
 *
 * `viewerId` is first so it stays required in front of the defaulted `daysAhead` — see
 * `getNewEventsSince` above for why that matters.
 */
export async function getEventsWithDeadlineSoon(
  viewerId: string | null,
  daysAhead = 3
): Promise<IEvent[]> {
  await connectDB();
  const now = new Date();
  const future = new Date(now.getTime() + daysAhead * 24 * 3600 * 1000);
  return Event.find({
    $and: [
      buildEventFilter({ includeOngoing: true }, viewerId),
      availableRegistrationFilter(now),
      { registrationDeadline: { $gte: now, $lte: future } },
    ],
  })
    .sort({ registrationDeadline: 1 })
    .lean() as unknown as Promise<IEvent[]>;
}

/**
 * Sources that look unhealthy, for the daily digest.
 * Disabled sources are excluded — the user silenced those on purpose.
 */
export async function getUnhealthySources(emptyThreshold = 3): Promise<UnhealthySource[]> {
  await connectDB();
  return Source.find({
    enabled: true,
    $or: [
      { consecutiveEmptyScrapes: { $gte: emptyThreshold } },
      { lastError: { $exists: true, $ne: null } },
    ],
  })
    .sort({ consecutiveEmptyScrapes: -1 })
    .lean() as unknown as UnhealthySource[];
}
