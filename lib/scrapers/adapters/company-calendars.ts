import { load } from 'cheerio';
import { parseEventDateTime } from '../../events/manual-input';
import { IST } from '../../format';
import { safeFetch } from '../../security/safe-fetch';
import { isBengaluru } from '../core/geo';
import { CLOSED, UNKNOWN_VENUE } from '../core/public-edition';
import { cleanSearchUrl } from '../flagship-search';
import { stripHtml } from '../core/text';
import type { RawEvent } from '../core/types';
import { rawOccurrenceKey, istDayKey } from '../core/event-match';
import { readReviewedEvents } from './reviewed-events';

export const ATLASSIAN_PAGE = 'https://www.atlassian.com/company/events';
export const NULL_BANGALORE = 'https://null.community/chapters/1-bangalore';
export const AWS_EVENTS = 'https://aws.amazon.com/events/';
export const REACTOR_FEEDS = ['Bengaluru', 'Bangalore'].map(city =>
  'https://developer.microsoft.com/reactor/api/events?search=' + city);
export const ZOHO_FEED = 'https://www.zoho.com/sites/zweb/json/zoho-events-data.json';
export const NVIDIA_FEED = 'https://www.nvidia.com/content/dam/en-zz/Solutions/about-nvidia/calendar/en-in.json';

const months = 'January February March April May June July August September October November December'.split(' ');

/** AWS publishes the event date and the CMS publication timestamp side by
 * side. Only the event date, confirmed by the same edition's heading, counts. */
export async function awsCalendar(html: string, errors: string[], review: string[],
  enabled: (url: string) => boolean, now = new Date()): Promise<RawEvent[]> {
  const $ = load(html);
  const events: RawEvent[] = [];
  const seen = new Set<string>();
  let cards = 0;
  for (const script of $('script[type="application/json"]')) {
    const text = $(script).text();
    if (!text.includes('itemMetaLocation')) continue;
    let items;
    try { items = JSON.parse(text)?.data?.items; } catch { continue; }
    if (!Array.isArray(items)) continue;
    for (const row of items) {
      const f = row?.fields;
      if (typeof f?.itemMetaLocation !== 'string' || typeof f.itemTitle !== 'string') continue;
      cards++;
      if (!/^(?:bangalore|bengaluru)(?:, India)?$/i.test(f.itemMetaLocation.trim()) ||
          /on.demand|watch|cancelled|sold out/i.test(f.itemCTALabel + ' ' + f.itemBadge)) continue;
      const start = parseEventDateTime(f.itemMetaDate + 'T00:00');
      const path = f.itemCTALink;
      if (!start || typeof path !== 'string' || !/^\/events\/[\w-]+(?:\/[\w-]+)*\/?$/.test(path)) {
        errors.push('Unsupported AWS local edition card');
        continue;
      }
      const url = new URL(path, AWS_EVENTS).href;
      if (istDayKey(start) <= istDayKey(now) || !enabled(url) || seen.has(url)) continue;
      seen.add(url);
      if (seen.size > 4) {
        review.push(url);
        continue;
      }
      try {
        const page = await safeFetch(url, { timeoutMs: 10000, allowRedirect: () => false });
        if (page.status !== 200 || page.truncated) {
          errors.push(page.status === 200 ? 'Truncated AWS edition' : 'AWS edition HTTP ' + page.status);
          if (page.status === 403 || page.status === 429) return events;
          continue;
        }
        const doc = load(page.body);
        doc('script,style,footer,nav,noscript').remove();
        if (CLOSED.test(doc('body').text().replace(/\s+/g, ' '))) continue;
        const heading = doc('h1[data-rg-n="HeadingText"]');
        const title = heading.text().trim();
        const subtitle = heading.siblings('p[data-rg-n="SubheadingText"]').text().trim();
        const [date, venue] = subtitle.split(/\s+\|\s+/);
        const [, month, day, year] = /^([A-Za-z]+) (\d{1,2}), (20\d\d)$/.exec(date) ?? [];
        const confirmed = firstDay(day + ' ' + month + ' ' + year);
        const registration = doc('a[href]').toArray().some(anchor =>
          /register now/i.test(doc(anchor).text()) &&
          /^https:\/\/(?:[\w-]+\.)?awsevents\.com\//.test(doc(anchor).attr('href')!));
        if (!confirmed || +confirmed !== +start || heading.length !== 1 ||
            !f.itemTitle.trim() || !title.toLowerCase().includes(f.itemTitle.trim().toLowerCase()) ||
            !registration || !venue || UNKNOWN_VENUE.test(venue) || !cityLabel.test(venue) ||
            /@|https?:|www\./i.test(title + venue)) {
          review.push(url);
          continue;
        }
        events.push({ title, description: title, source: 'company', sourceUrl: url, applyLink: url,
          organizer: 'AWS', city: 'Bengaluru', venue, startDateTime: start, dateOnlyStart: true,
          timezone: IST, rawFormat: 'offline', isFree: null });
      } catch { errors.push('AWS edition unavailable'); }
    }
  }
  if (!cards) throw new Error('No recognizable AWS calendar cards');
  return events;
}

/** These public JSON feeds include third-party exhibitors, multi-day ranges,
 * and occasionally a display cutoff instead of an end time. Surface local
 * links for review only. Don't turn an exhibitor into the host. */
export function companyFeedLeads(url: string, payload: unknown, now = new Date()): string[] {
  if (REACTOR_FEEDS.includes(url)) {
    // An empty search is authoritative only with a zero total. Never mistake
    // a schema change, partial first page or unrelated overseas hit for one.
    const data = payload as { items?: unknown; totalItems?: unknown };
    if (!Array.isArray(data?.items) || data.totalItems !== data.items.length) {
      throw new Error('Incomplete Reactor search');
    }
    const links: string[] = [];
    for (const item of data.items) {
      if (typeof item?.title !== 'string' || typeof item.location !== 'string') throw new Error('Invalid Reactor item');
      if (!cityLabel.test(item.locationDisplayCity || item.location)) continue;
      const start = typeof item.startDateTimeUtc === 'string' && parseEventDateTime(item.startDateTimeUtc);
      const link = item.primaryRegistrationUrl;
      if (!start || typeof link !== 'string' || !/^https:\/\/developer\.microsoft\.com\/reactor\/events\/\d+\/?$/.test(link)) {
        throw new Error('Invalid Reactor edition');
      }
      if (start >= now && !CLOSED.test(item.title)) links.push(link);
    }
    return links;
  }
  const zoho = url === ZOHO_FEED;
  const items = zoho ? (payload as { eventLists?: unknown })?.eventLists : payload;
  if (!Array.isArray(items) || !items.length) throw new Error('Company event feed missing');
  const links = new Set<string>();
  let parsed = 0;
  for (const item of items) {
    const city = zoho ? item?.city : item?.location;
    const label = zoho ? item?.eventEndDate : item?.startDate;
    if (typeof city !== 'string' || typeof label !== 'string' || typeof item.title !== 'string') continue;
    const local = cityLabel.test(city);
    const parts = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2}|\d{4})$/.exec(label.trim());
    const day = parts ? [parts[3].padStart(4, '20'), parts[zoho ? 2 : 1].padStart(2, '0'),
      parts[zoho ? 1 : 2].padStart(2, '0')].join('-') : label;
    const start = parseEventDateTime(day + 'T00:00');
    if (!start && local) throw new Error('Unsupported local company feed date');
    if (!start) continue;
    parsed++;
    if (!local || day < istDayKey(now) || CLOSED.test(item.title)) continue;
    const link = cleanSearchUrl(zoho ? item.learnMoreLink : item.url);
    if (!link) throw new Error('Local company feed edition missing a public link');
    links.add(link);
  }
  if (!parsed) throw new Error('Unrecognized company event feed');
  return [...links];
}

function firstDay(label: string) {
  const parts = /^(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))? ([A-Za-z]+) (20\d\d)$/.exec(label.trim());
  if (!parts) return;
  const month = months.indexOf(parts[3]) + 1;
  if (!month || (parts[2] && +parts[2] < +parts[1])) return;
  return parseEventDateTime(parts[4] + '-' + String(month).padStart(2, '0') + '-' + parts[1].padStart(2, '0') + 'T00:00');
}

interface Block {
  type?: string;
  parameters?: Record<string, { value?: string }>;
  slots?: { component?: Block[] };
}

/** Read the public Uniform composition as data. A date, location, heading and
 * registration URL must belong to one card. Never pair neighbouring cities. */
export function atlassianCalendar(html: string): RawEvent[] {
  const data = html.match(/\bwindow\._uniformPreloadedComposition\s*=\s*(\{[^\n\r]*\})\s*;?\s*$/m)?.[1];
  if (!data) throw new Error('missing Atlassian calendar');
  let root: unknown;
  try { root = JSON.parse(data); } catch { throw new Error('invalid Atlassian calendar'); }
  const queue = [root];
  const rows = new Map<string, RawEvent>();
  const reviews = readReviewedEvents().events.filter(event => event.organizer === 'Atlassian');
  let cards = 0;
  while (queue.length) {
    const node = queue.pop();
    if (!node || typeof node !== 'object') continue;
    queue.push(...Object.values(node));
    const card = node as Block;
    const parts = card.slots?.component;
    if (card.type !== 'blockContainer' || !Array.isArray(parts)) continue;
    const title = parts.find(p => p?.type === 'contentBlock')?.parameters?.title?.value;
    const action = parts.find(p => p?.type === 'link')?.parameters;
    const href = action?.href?.value;
    const details = parts.find(p => p?.type === 'blockContainer')?.slots?.component;
    if (!Array.isArray(details) || typeof title !== 'string' || !title.trim() || typeof href !== 'string') continue;
    const field = (name: string) => details.find(p => p?.type === 'textWithIcon' &&
      p.parameters?.icon?.value === name)?.parameters?.text?.value;
    const date = field('CalendarIcon');
    const city = field('LocationIcon');
    if (typeof date !== 'string' || typeof city !== 'string') continue;
    cards++;
    if (!/^(?:Bangalore|Bengaluru)(?:, India)?$/i.test(city.trim())) continue;
    if (!/register|sign up|join/i.test(action?.text?.value ?? '')) continue;
    const start = firstDay(date);
    if (!start || !/^https:\/\/events\.atlassian\.com\/[a-z0-9-]+(?:\/home)?\/?(?:\?|$)/i.test(href)) {
      throw new Error('unsupported Bengaluru registration card');
    }
    const url = href.split('?')[0].replace(/\/$/, '');
    const reviewed = reviews.find(event => event.sourceUrl.replace(/\/home\/?$/, '') === url.replace(/\/home$/, '') &&
      istDayKey(event.startDateTime) === istDayKey(start));
    // Preserve the exact organizer page, ticket information and time when a
    // date-only calendar card is also in the reviewed feed.
    const event: RawEvent = reviewed ?? {
      title: title.trim(), description: title.trim(), source: 'company', organizer: 'Atlassian',
      city: 'Bengaluru', sourceUrl: url, startDateTime: start, dateOnlyStart: true,
      timezone: IST, rawFormat: 'offline', isFree: null,
    };
    rows.set(rawOccurrenceKey(event), event);
  }
  if (!cards) throw new Error('no recognizable Atlassian calendar cards');
  return [...rows.values()];
}

/** The chapter repeats the same id for the archive. Only read the first
 * (upcoming) section and require Bengaluru in the individual event path. */
export function nullBangaloreCalendar(html: string): RawEvent[] {
  const $ = load(html);
  const upcoming = $('[id="chapter-upcoming-events"]').first();
  if (upcoming.text().includes('No upcoming event for this chapter.')) return [];
  const events: RawEvent[] = [];
  upcoming.find('tbody tr').each((_, el) => {
    const row = $(el);
    const href = row.find('a[href^="/events/"]').first().attr('href') ?? '';
    const title = row.find('td').eq(2).find('strong').first().text().trim();
    const date = row.find('td').first().find('u').first().text().trim();
    const start = parseEventDateTime(date + 'T00:00');
    if (!/^\/events\/\d+-(?:bangalore|bengaluru)-[\w-]+$/.test(href) || !start || !title ||
        isBengaluru({ address: title }) !== true || /archive|cancelled|postponed/i.test(row.text())) return;
    events.push({ title, description: title, source: 'company', sourceUrl: new URL(href, NULL_BANGALORE).href,
      organizer: 'null Bangalore', city: 'Bengaluru', startDateTime: start, dateOnlyStart: true,
      timezone: IST, isFree: null });
  });
  if (!events.length) throw new Error('missing null Bangalore upcoming events');
  return events;
}

const dateLabel = /\b(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2}(?:[-–]\d{1,2})?,?\s+20\d\d|20\d\d-\d\d-\d\d)\b/i;
const cityLabel = /\b(?:bengaluru|bangalore|blr)\b/i;

/** A "Notify me" tour stop is a lead, never an open registration. Require
 * city, action and date on the same card and an exact public notify path. */
export function githubTourLeads(html: string): string[] {
  const $ = load(html);
  const links = new Set<string>();
  for (const anchor of $('a[href]')) {
    const link = cleanSearchUrl($(anchor).attr('href')!);
    if (!link || !/^https:\/\/aitour\.microsoft\.com\/flow\/microsoft\/aitour\d+\/notifyme(?:bengaluru|bangalore)\/page\/notifyme$/i.test(link)) continue;
    const card = $(anchor).closest('[data-ref^="card-action-"]').text();
    if (cityLabel.test(card) && /notify me/i.test(card) && /[a-z]+ \d{1,2}, 20\d\d/i.test(card)) links.add(link);
  }
  return [...links];
}

/** A readable overseas tour is different from a blocked request, an empty
 * JS shell or an unparsed local edition. Never invent events from prose.
 * Check visible dated listings and links, excluding site-wide navigation. */
export function noLocalEditions(html: string): boolean {
  const $ = load(html);
  $('script,style,noscript,nav,footer,header').remove();
  const body = stripHtml($('body').html() ?? '').replace(/\s+/g, ' ');
  if (!/\b(events?|webinars?|conferences?|meetups?)\b/i.test(body) ||
      !dateLabel.test(body) || cityLabel.test(body)) return false;
  const links = $('a[href]').map((_, el) => $(el).attr('href')).get();
  return (links.some(url => /events?|conference|webinar|register|meetup/i.test(url)) ||
    /\b(?:register now|upcoming events|upcoming in person|upcoming digital)\b/i.test(body)) &&
    !links.some(url => /bengaluru|bangalore/i.test(url));
}
