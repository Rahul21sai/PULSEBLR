import { load } from 'cheerio';
import { parseEventDateTime } from '../../events/manual-input';
import { IST } from '../../format';
import { isBengaluru } from '../core/geo';
import { stripHtml } from '../core/text';
import type { RawEvent } from '../core/types';
import { rawOccurrenceKey, istDayKey } from '../core/event-match';
import { readReviewedEvents } from './reviewed-events';

export const ATLASSIAN_PAGE = 'https://www.atlassian.com/company/events';
export const NULL_BANGALORE = 'https://null.community/chapters/1-bangalore';

const months = 'January February March April May June July August September October November December'.split(' ');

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
