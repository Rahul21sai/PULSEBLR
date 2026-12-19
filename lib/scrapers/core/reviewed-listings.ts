import { allEventsListingId, istDayKey } from './event-match';

type Listing = { source: string; sourceUrl: string; startDateTime: Date; dateOnlyStart?: boolean };
type Review = { retired: Listing; preferred?: Listing };

// Decisions are about individual performances, never whole groups, titles or date ranges.
// Reuse the same public identities for the bounded data repair and subsequent scrapes.
const meetup = (path: string, time: string): Listing => ({
  source: 'meetup', sourceUrl: 'https://www.meetup.com/' + path, startDateTime: new Date(time),
});

export const reviewedListings: readonly Review[] = [
  // These four pages returned 404. The AI chapter's calendar omitted this date
  // and still listed later meetings. The CMMI chapter itself was withdrawn.
  { retired: meetup('ai-performance-engineering-bangalore/events/shvnttyjcqbcc/', '2026-12-21T16:00Z') },
  { retired: meetup('bangalore-cmmi-audits-meetup-group/events/rtwpxtyjcqbkc/', '2026-12-27T05:30Z') },
  { retired: meetup('bangalore-cmmi-audits-meetup-group/events/vqwpxtyjcqbkc/', '2026-12-27T05:30Z') },
  { retired: meetup('bangalore-cmmi-audits-meetup-group/events/rtwpxtykccbgc/', '2027-01-24T05:30Z') },
  {
    // Same CMRIT talk and speaker. Only the Meetup page was still accepting attendees.
    retired: {
      source: 'eventbrite', startDateTime: new Date('2026-12-20T10:30Z'),
      sourceUrl: 'https://www.eventbrite.com/e/5-year-bet-long-horizon-roadmapping-when-you-cant-push-an-update-tickets-2006367962586',
    },
    preferred: meetup('lead-like-a-product-manager/events/317772688/', '2026-12-20T10:30Z'),
  },
  {
    // AllEvents supplied a placeholder time for the same KTPO conference.
    retired: {
      source: 'allevents', startDateTime: new Date('2027-01-20T13:30Z'), dateOnlyStart: true,
      sourceUrl: 'https://allevents.in/bangalore/grace-hopper-celebration-india-2027/4100030060392152',
    },
    preferred: {
      source: 'company', startDateTime: new Date('2027-01-20T03:30Z'), sourceUrl: 'https://ghci.anitabindia.org/',
    },
  },
];

function publicIdentity({ source, sourceUrl }: Listing): string | undefined {
  try {
    const url = new URL(sourceUrl);
    if (!/^https?:$/.test(url.protocol)) return;
    const host = url.hostname.replace(/^www\./, '');
    if (source === 'meetup' && host === 'meetup.com') {
      return /^\/([\w-]+\/events\/[a-z0-9]+)\/?$/i.exec(url.pathname)?.[1].toLowerCase();
    }
    if (source === 'eventbrite' && /^eventbrite\.(com|in)$/.test(host)) {
      return /^\/e\/(?:[^/]+-tickets-)?(\d+)\/?$/.exec(url.pathname)?.[1];
    }
    if (source === 'allevents') return allEventsListingId(sourceUrl);
    if (source === 'company') return host + url.pathname;
  } catch {
    return;
  }
}

export function sameReviewedListing(row: Listing, expected: Listing) {
  if (row.source !== expected.source || +row.startDateTime !== +expected.startDateTime) return false;
  const key = publicIdentity(row);
  return !!key && key === publicIdentity(expected);
}

/** Gate before tagging AND at direct ingestion, even if a repost has a different title/hash. */
export function reviewedRejection(row: Listing): 'unavailable' | 'duplicate' | undefined {
  for (const { retired, preferred } of reviewedListings) {
    if (retired.source !== row.source) continue;
    if (sameReviewedListing(row, retired)) return preferred ? 'duplicate' : 'unavailable';
    // The same ticket might arrive before or after time enrichment. Only
    // accept a date-only fallback on the same IST day or the known real start.
    if (preferred && (row.dateOnlyStart || (retired.dateOnlyStart && +row.startDateTime === +preferred.startDateTime)) &&
        istDayKey(row.startDateTime) === istDayKey(preferred.startDateTime) &&
        publicIdentity(row) === publicIdentity(retired)) return 'duplicate';
  }
}
