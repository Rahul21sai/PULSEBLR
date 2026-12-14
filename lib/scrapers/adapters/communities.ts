// A chapter is a discovery source, never proof of the venue. Read only the
// publisher's upcoming links, then validate each occurrence on its own page.
import { load } from 'cheerio';
import { safeFetch } from '../../security/safe-fetch';
import { istDayKey } from '../core/event-match';
import { isBengaluru, offCityReason } from '../core/geo';
import { rawEventsFromIcs } from '../core/ics';
import { collectEventNodes, eventNodeToRawEvent, extractJsonLdBlocks, extractNextData } from '../core/jsonld';
import { CLOSED, UNKNOWN_VENUE } from '../core/public-edition';
import { absoluteUrl, stripHtml, truncate } from '../core/text';
import type { RawEvent, ScrapeResult } from '../core/types';
import { cleanSearchUrl } from '../flagship-search';
import type { CommunityCalendar as Calendar } from '../community-calendars';

const MAX_EDITIONS = 8;

// Valid public pages with incomplete details need another check, not a
// network outage alert. Messages are fixed here, never taken from the page.
export class NeedsReview extends Error {}

/** A disabled calendar or edition stays disabled across trailing-slash redirects. */
export function communityUrlEnabled(url: string, enabled: (url: string) => boolean) {
  const key = url.replace(/\/$/, '');
  return enabled(key) && enabled(key + '/');
}

async function readPage(url: string, accept = 'text/html'): Promise<string> {
  const page = await safeFetch(url, {
    timeoutMs: 8000, accept,
    allowRedirect: next => next.href.replace(/\/$/, '') === url.replace(/\/$/, ''),
  });
  if (page.status !== 200 || page.truncated || !page.body) throw new Error('Incomplete community page');
  return page.body;
}

interface PageData {
  props?: { pageProps?: {
    chapterSlug?: string;
    prerenderData?: { upcomingEvents?: { results?: { url?: string }[]; count?: number } };
    eventData?: {
      id?: number; status?: string; url?: string; is_hidden?: boolean; hide_location?: boolean;
      audience_type?: string; description_short?: string; chapter_title?: string;
      total_capacity?: number; total_attendees?: number;
    };
    initialData?: {
      user?: { username?: string; api_id?: string };
      data?: {
        sold_out?: boolean; waitlist_active?: boolean; registration_availability?: string;
        event?: { api_id?: string; visibility?: string; location_type?: string };
        hosts?: { username?: string }[];
      };
    };
  } };
}

function pageData(html: string) {
  return (extractNextData(html) as PageData | null)?.props?.pageProps;
}

// Paytm co-hosts events on other calendars. Its public host page is the
// stable reference, while the "Personal" calendar of one past edition isn't.
async function hostedLinks(source: Calendar, html: string, errors: string[]) {
  const user = pageData(html)?.initialData?.user;
  if (!user?.username || source.url !== 'https://luma.com/user/' + user.username ||
      !user.api_id || !/^usr-[a-zA-Z0-9]+$/.test(user.api_id)) throw new Error('Host profile missing');
  const feed = 'https://api.lu.ma/user/profile/events-hosting?user_api_id=' + user.api_id +
    '&pagination_limit=50&period=future';
  const data = JSON.parse(await readPage(feed, 'application/json'));
  if (!Array.isArray(data?.entries)) throw new Error('Host event list missing');
  if (data.has_more) errors.push('More than 50 hosted events, additional entries require review');
  const links: string[] = [];
  for (const entry of data.entries) {
    const event = entry?.event;
    if (event?.visibility !== 'public' || event.location_type === 'online' ||
        !/^[\w-]+$/.test(event.url ?? '') || entry.waitlist_active ||
        entry.registration_availability !== 'open') continue;
    if (!isBengaluru({ city: event.geo_address_info?.city, address: event.geo_address_info?.full_address,
      lat: event.coordinate?.latitude, lng: event.coordinate?.longitude })) continue;
    const url = cleanSearchUrl('https://luma.com/' + event.url);
    if (url) links.push(url);
  }
  return links;
}

export function bevyEditionLink(href: string, chapter: string): string | undefined {
  const url = cleanSearchUrl(absoluteUrl(href, chapter) ?? '');
  if (!url || new URL(url).origin !== new URL(chapter).origin) return;
  if (/^\/events\/details\/[\w-]+\/?$/i.test(new URL(url).pathname)) return url;
}

async function upcomingLinks(source: Calendar, html: string, errors: string[]): Promise<string[]> {
  if (source.kind === 'luma-host') return hostedLinks(source, html, errors);
  if (source.kind === 'bevy') {
    const props = pageData(html);
    const list = props?.prerenderData?.upcomingEvents;
    if (!Array.isArray(list?.results) || '/' + props?.chapterSlug + '/' !== new URL(source.url).pathname) {
      throw new Error('Chapter upcoming list missing');
    }
    if (list.count && list.count > list.results.length) errors.push('Chapter returned a partial upcoming list');
    const links = list.results.map(row => bevyEditionLink(row?.url ?? '', source.url));
    if (links.some(url => !url)) errors.push('Unrecognized chapter edition link');
    return links.filter((url): url is string => Boolean(url));
  }

  const $ = load(html);
  if (source.kind === 'azure') {
    const section = $('h2').filter((_, h) => /^upcoming events$/i.test($(h).text().trim())).closest('section');
    if (!section.length) throw new Error('Azure upcoming section missing');
    const links: string[] = [];
    for (const anchor of section.find('a[href]')) {
      const url = cleanSearchUrl($(anchor).attr('href')!);
      if (url && /^https:\/\/techskilll\.com\/(?:event|hackathon)\/[\w-]+\/?$/.test(url)) links.push(url);
      else errors.push('Unrecognized Azure event link');
    }
    return links;
  }

  // The group sidebar duplicates the next event. Its past-event cards have
  // identical URL shapes, so match only the two upcoming sections.
  const links: string[] = [];
  for (const anchor of $('a[href*="/event/"]')) {
    const section = $(anchor).parent().parent().children().first().text().trim();
    if (!/^(?:Next event|Upcoming Events)\b/i.test(section)) continue;
    const url = cleanSearchUrl(absoluteUrl($(anchor).attr('href'), source.url) ?? '');
    const prefix = source.url + '/event/';
    if (url?.startsWith(prefix) && /^[\w-]+$/.test(url.slice(prefix.length))) links.push(url);
  }
  if (!links.length && !/No upcoming events scheduled/i.test($('body').text())) {
    throw new Error('Open Community Groups listing missing');
  }
  return links;
}

function publicCopy(text: string) {
  return truncate(stripHtml(text).replace(/(?:https?:\/\/|www\.)\S+|\S+@\S+|\+91[\s-]*\d[\d\s-]{8,}\d/gi, '')
    .replace(/[ \t]+/g, ' ').trim(), 2000);
}

// Schema.org enums may be written as URLs or JSON-LD node references.
function term(value: unknown): string {
  if (Array.isArray(value)) return value.map(term).join(' ');
  if (value && typeof value === 'object' && '@id' in value) return String(value['@id']);
  return typeof value === 'string' ? value : '';
}

function structuredEdition(source: Calendar, html: string, url: string, now: Date): RawEvent | null | undefined {
  // Respect publication settings before reporting ambiguous details. Even a
  // review entry would expose the edition URL in a public Actions summary.
  const props = source.kind === 'azure' ? undefined : pageData(html);
  const bevy = props?.eventData;
  const luma = props?.initialData?.data;
  if (source.kind === 'bevy') {
    if (bevy?.is_hidden || bevy?.hide_location) return null;
    if (!bevy?.id || !Number.isSafeInteger(bevy.id) || bevy.id < 1 ||
        bevyEditionLink(bevy.url ?? '', url)?.replace(/\/$/, '') !== url.replace(/\/$/, '')) {
      throw new Error('Chapter edition details missing');
    }
    if (bevy.status !== 'Published') return null;
    if (!['IN_PERSON', 'HYBRID'].includes(bevy.audience_type ?? '')) return;
  } else if (source.kind === 'luma-host') {
    if (luma?.event?.visibility !== 'public' || luma.event.location_type === 'online' ||
        !luma.hosts?.some(host => host.username && source.url === 'https://luma.com/user/' + host.username)) return;
    if (luma.sold_out || luma.waitlist_active || luma.registration_availability !== 'open') return null;
  }
  const nodes = collectEventNodes(extractJsonLdBlocks(html));
  if (!nodes.length) throw new Error('Missing edition data');
  if (nodes.length > 1) throw new NeedsReview('Multiple events on one page');
  const node = nodes[0];
  if (/cancel|postpon|movedonline/i.test(term(node.eventStatus))) return null;
  if ([node.startDate, node.endDate].some(date => Array.isArray(date) && date.length > 1)) {
    throw new NeedsReview('Multiple dates on one edition');
  }
  if (Array.isArray(node.location)) {
    const physical = node.location.filter(place => !/VirtualLocation/i.test(term(place?.['@type'])));
    if (!physical.length) return;
    if (physical.length > 1) throw new NeedsReview('Multiple locations need a Bengaluru date');
    if (node.location.length > 1 && !/Mixed/i.test(term(node.eventAttendanceMode))) return;
    node.location = physical[0];
  }
  const offers = Array.isArray(node.offers) ? node.offers : node.offers ? [node.offers] : [];
  if (offers.length) {
    const available = offers.filter(offer => offer && !/\b(?:SoldOut|OutOfStock|Discontinued)\b/i.test(term(offer.availability)) &&
      !(offer.validThrough && Date.parse(offer.validThrough) <= +now));
    if (!available.length) return null;
    node.offers = available; // Expired ticket tiers cannot establish the current price.
  }
  const event = eventNodeToRawEvent(node, { baseUrl: url, source: 'company' });
  if (!event || cleanSearchUrl(event.sourceUrl)?.replace(/\/$/, '') !== url.replace(/\/$/, '')) {
    throw new Error('Edition identity mismatch');
  }
  event.organizer = source.label;

  if (source.kind === 'bevy' && bevy) {
    const data = bevy;
    if (data.total_capacity && data.total_capacity > 0) {
      if ((data.total_attendees ?? 0) >= data.total_capacity) return null;
      event.capacity = data.total_capacity;
    }
    if (data.total_attendees && data.total_attendees > 0) event.attendeeCount = data.total_attendees;
    event.source = 'bevy';
    // Different Bevy tenants can issue the same numeric ID. Keep the original
    // key for the primary GDG feed and include the tenant for all other hosts.
    const host = new URL(url).hostname;
    event.sourceEventId = host === 'gdg.community.dev' ? 'bevy-' + data.id : 'bevy:' + host + ':' + data.id;
    if (data.chapter_title && source.label === 'Bevy') event.organizer = data.chapter_title;
    if (data.audience_type === 'HYBRID') event.rawFormat = 'hybrid';
    if (data.description_short) event.description = data.description_short;
  } else if (source.kind === 'luma-host') {
    event.source = 'luma';
    const id = luma?.event?.api_id;
    event.sourceEventId = id && /^evt-[a-z0-9_-]+$/i.test(id) ? id : undefined;
  }
  return event;
}

export async function readCommunityEdition(
  source: Calendar, url: string, now: Date, unavailable: Set<string> = new Set()
): Promise<RawEvent | undefined> {
  const html = await readPage(url);
  const $ = load(html);
  $('script,style,nav,footer,noscript').remove();
  const copy = stripHtml($('body').html() ?? '').replace(/\s+/g, ' ');
  if (CLOSED.test(copy) || /\b(?:registration not open|waitlist[- ]only|subject to approval of venue)\b/i.test(copy)) {
    unavailable.add(url.replace(/\/$/, ''));
    return;
  }

  let event: RawEvent | null | undefined;
  if (source.kind === 'ocg') {
    if (!/\b(?:in-person|hybrid) event\b/i.test(copy)) return;
    const calendar = await readPage(url + '/calendar.ics', 'text/calendar');
    if (/^(?:CLASS:(?:PRIVATE|CONFIDENTIAL)|STATUS:CANCELLED)/im.test(calendar)) {
      unavailable.add(url.replace(/\/$/, ''));
      return;
    }
    const events = rawEventsFromIcs(calendar, { source: 'company', organizer: source.label, fallbackUrl: url });
    if (events.length !== 1 || events[0].sourceUrl !== url) throw new Error('Missing or ambiguous chapter calendar');
    event = events[0];
    if (/\bhybrid event\b/i.test(copy)) event.rawFormat = 'hybrid';
  } else {
    event = structuredEdition(source, html, url, now);
  }

  if (event === undefined) return;
  if (event === null || event.soldOut || event.tags?.some(tag => tag === '__cancelled' || tag === '__postponed') ||
      CLOSED.test(event.title + ' ' + event.description)) {
    unavailable.add(url.replace(/\/$/, ''));
    return;
  }
  if (event.rawFormat === 'online') return;
  if (event.dateOnlyStart ? istDayKey(event.startDateTime) <= istDayKey(now) : !(event.startDateTime > now)) return;
  if (event.endDateTime && !(event.endDateTime >= event.startDateTime)) return;
  if (offCityReason(event) || !isBengaluru(event) || (event.city && offCityReason({ city: event.city }))) return;
  if (!event.venue?.trim() || UNKNOWN_VENUE.test(event.venue.trim())) throw new NeedsReview('Venue not yet public');
  if (/\b(?:placeholder|test event|to be updated|topic tbd)\b/i.test(event.title)) {
    throw new NeedsReview('Placeholder programme');
  }
  if (/@|https?:|www\.|\+91[\s-]*\d/i.test([event.title, event.organizer, event.venue, event.address].join(' '))) return;
  return {
    ...event, description: publicCopy(event.description) || event.title,
    // Generic JSON-LD @id and iCal UID can include query tokens or email addresses.
    sourceEventId: event.source === 'company' ? url : event.sourceEventId,
    sourceUrl: url, applyLink: url, onlineLink: undefined, isFree: event.isFree ?? null,
    imageUrl: event.imageUrl ? cleanSearchUrl(event.imageUrl) : undefined,
  };
}

export async function scrapeCommunity(
  source: Calendar, now: Date, seen: Set<string> = new Set(),
  enabled: (url: string) => boolean = () => true, unavailable: Set<string> = new Set()
): Promise<ScrapeResult> {
  const startedAt = new Date();
  const errors: string[] = [];
  const review: string[] = [];
  const events: RawEvent[] = [];
  try {
    const candidates = await upcomingLinks(source, await readPage(source.url), errors);
    const links = [...new Set(candidates)].filter(link =>
      communityUrlEnabled(link, enabled) && !seen.has(link.replace(/\/$/, '')));
    if (links.length > MAX_EDITIONS) errors.push('Additional editions beyond the 8-page limit need review');
    // The outer pool runs four calendars at once. Keep each chapter sequential.
    for (const url of links.slice(0, MAX_EDITIONS)) {
      const key = url.replace(/\/$/, '');
      if (seen.has(key)) continue;
      seen.add(key);
      try {
        const event = await readCommunityEdition(source, url, now, unavailable);
        if (event) events.push(event);
      } catch (error) {
        if (error instanceof NeedsReview) review.push(error.message + ' — ' + url);
        else errors.push('Check edition details: ' + url);
      }
    }
  } catch {
    errors.push('Could not read the public upcoming calendar: ' + source.url);
  }
  return { sourceId: source.url, label: source.label, events, errors, review, startedAt, durationMs: Date.now() - +startedAt };
}
