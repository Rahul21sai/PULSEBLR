import { load } from 'cheerio';
import { BENGALURU_COMPANIES, lookupCompany } from '../../companies/bengaluru';
import { BENGALURU_VENUES } from '../../companies/venues';
import { companySlug } from '../../companies/registry';
import { cancelledGidsEdition } from '../../events/withdrawn-editions';
import { safeFetch } from '../../security/safe-fetch';
import { istDayKey, rawOccurrenceKey } from '../core/event-match';
import { isBengaluru, offCityReason } from '../core/geo';
import { mapPool } from '../core/http';
import { rawEventsFromHtml } from '../core/jsonld';
import { CLOSED, UNKNOWN_VENUE } from '../core/public-edition';
import type { RawEvent, ScrapeResult } from '../core/types';
import { cleanSearchUrl, searchFlagships, type NewsCoverage } from '../flagship-search';

const CITY = /bengaluru|bangalore|\bblr\b/i;
const TECH = /\b(?:ai|ml|cloud|data|developers?|devcon|software|devops|tech(?:nology)?|security|cybersecurity|engineering|startup[s]?|founders?|fintech|hardware|semiconductors?|robotics|open source|infrastructure|networking|platform|database|machine learning|artificial intelligence|vlsi|embedded|automation|digital|3d printing)\b/i;

// Allow individual cross-host editions explicitly. Never infer ownership from
// a common parent domain (e.g. tenant or publishing platforms).
const editionHosts: Record<string, string[]> = {
  Amazon: ['reinvent.awsevents.com'],
  Atlassian: ['events.atlassian.com'],
  'Analytics India Magazine': [
    'aim.media', 'events.aim.media', 'mlds.analyticsindiamag.com',
    'des.analyticsindiamag.com', 'cypher.analyticsindiamag.com',
  ],
  'EFY Group': ['aidevcon.in'],
  Google: ['io.google', 'cloud.google.com', 'cloudonair.withgoogle.com'],
  GitHub: ['githubuniverse.com'],
  IBM: ['events.ibm.com'],
  'Indian Exhibition Services': ['aiindiaexpo.com', 'chipconindiaexpo.com', 'dccindiaexpo.com', '3dprintxpo.com', 'indiainventsexpo.com'],
  Microsoft: ['aitour.microsoft.com', 'developer.microsoft.com', 'ignite.microsoft.com'],
  'Red Hat': ['events.redhat.com'],
  Snowflake: ['events.snowflake.com'],
  Splunk: ['discover.splunk.com'],
  Zscaler: ['info.zscaler.com'],
};

export interface Focus {
  company?: string;
  venue?: string;
}

export function resolveFocus(company?: string, venue?: string): Focus {
  if (company !== undefined && venue !== undefined) throw new Error('Choose one company or venue');
  if (company !== undefined) {
    const match = lookupCompany(company);
    if (!match) throw new Error('Unknown or ambiguous company. Use a name in the company directory.');
    return { company: match.name };
  }
  if (venue !== undefined) {
    const matches = BENGALURU_VENUES.filter(v =>
      [v.name, ...(v.aliases ?? [])].some(value => companySlug(value) === companySlug(venue))
    );
    if (matches.length !== 1) throw new Error('Choose a unique venue name from the Bengaluru directory.');
    return { venue: matches[0].name };
  }
  return {};
}

// Alternate public calendars verified on the publishers' own event sites.
// Keep the primary URL as the source key so disabling it also disables fallback.
const alternateCalendars: Record<string, string> = {
  Datadog: 'https://events.datadoghq.com/summits/',
  GitLab: 'https://about.gitlab.com/events/',
  OutSystems: 'https://usergroups.outsystems.com/bangalore/',
  Snowflake: 'https://usergroups.snowflake.com/bengaluru/',
};
const MLDS = 'https://mlds.analyticsindiamag.com/';
const LINUX_FOUNDATION = 'https://events.linuxfoundation.org/';

interface Source {
  name: string;
  calendar?: string;
  hosts: Set<string>;
}

function host(url: URL): string {
  return url.hostname.replace(/^www\./, '');
}

const sources: Source[] = BENGALURU_COMPANIES.map(company => {
  const website = company.website;
  const hosts = new Set(editionHosts[company.name] ?? []);
  if (company.calendar) hosts.add(host(new URL(company.calendar)));
  const alternate = alternateCalendars[company.name];
  if (alternate) hosts.add(host(new URL(alternate)));
  if (website && website.startsWith('https://') && new URL(website).pathname === '/') {
    hosts.add(host(new URL(website)));
  }
  return { name: company.name, calendar: company.calendar, hosts };
});

function trusted(source: Source, url: string): boolean {
  const parsed = new URL(url);
  if (!source.hosts.has(host(parsed))) return false;
  if (host(parsed) === 'github.com') return /^\/resources\/events(?:\/|$)/.test(parsed.pathname);
  return true;
}

function cleanLink(value: string, base: string) {
  try {
    return cleanSearchUrl(new URL(value, base).href);
  } catch {
    return undefined;
  }
}

function key(value: string) {
  return value.replace(/\/$/, '');
}

async function readPage(source: Source, url: string) {
  const response = await safeFetch(url, {
    timeoutMs: 11000,
    allowRedirect: next => trusted(source, next.href) && (cleanSearchUrl(next.href) === next.href ||
      (url === 'https://developers.google.com/events' &&
       /^https:\/\/developers\.google\.com\/events\?hl=[a-z]{2,3}(?:-[\w]{2,4})?$/.test(next.href)) ||
      (url === 'https://www.salesforce.com/in/events/' &&
       next.href === 'https://www.salesforce.com/in/events/?bc=DB')),
  });
  if (response.status !== 200 || response.truncated || !/html/i.test(response.contentType)) {
    throw new Error(response.status !== 200 ? 'HTTP ' + response.status :
      response.truncated ? 'oversize' : 'not HTML');
  }
  if (!trusted(source, response.finalUrl)) throw new Error('Unexpected organizer host');
  return { url: response.finalUrl, html: response.body };
}

// A city from a different card on a global tour is never evidence for this link.
/** Prioritize explicit upcoming editions over undated pages and archive posts.
 * Keep old slugs as a last resort since organizers sometimes reuse those URLs. */
export function prioritizeEditions(links: string[], now: Date): string[] {
  const year = Number(istDayKey(now).slice(0, 4));
  const priority = (value: string) => {
    const years = new URL(value).pathname.match(/(?<!\d)20\d\d(?!\d)/g)?.map(Number);
    if (!years?.length) return 1;
    if (years.some(y => y === year || y === year + 1)) return 0;
    return 2;
  };
  return links.map(url => ({ url, rank: priority(url) }))
    .sort((a, b) => a.rank - b.rank).map(row => row.url);
}

export function calendarLinks(html: string, base: string): string[] {
  const urls = new Set<string>();
  function add(href: string, nearby: string) {
    const url = cleanLink(href, base);
    if (!url || key(url) === key(base.split('?')[0]) || CLOSED.test(nearby)) return;
    if (CITY.test(url) || CITY.test(nearby)) urls.add(url);
  }
  const $ = load(html);
  // A speaker's employer or sponsor's link can mention Bengaluru independently
  // of the actual conference. Only use the publisher's edition links here.
  if (base === MLDS) {
    $('a[href]').each((_, el) => {
      const link = cleanLink($(el).attr('href')!, base);
      if (link && /^https:\/\/mlds\.analyticsindiamag\.com\/ai-conference-(?:bangalore|bengaluru)-20\d\d\/?$/.test(link)) {
        urls.add(link);
      }
    });
    if (!urls.size) throw new Error('Missing local MLDS directory');
    return [...urls];
  }
  if (base === LINUX_FOUNDATION) {
    const cards = $('.event .event-title a[href]');
    if (!cards.length) throw new Error('Missing Linux Foundation calendar');
    cards.each((_, el) => {
      const anchor = $(el);
      const location = anchor.closest('.event').find('.event-meta .country').text();
      if (CITY.test(location)) add(anchor.attr('href')!, location);
    });
    return [...urls];
  }
  $('a[href]').each((_, el) => {
    const anchor = $(el);
    const card = anchor.closest('article,li,tr,.card,.event,.event-card,.event-item,.event-listing,[data-event]');
    const parent = anchor.parent();
    const context = card.length ? card.text().trim()
      : parent.is('div,p,section') && parent.find('a[href]').length === 1 ? parent.text().trim() : '';
    add(anchor.attr('href')!, context.length && context.length < 900 ? context : anchor.text());
  });
  for (const event of rawEventsFromHtml(html, { baseUrl: base, source: 'company' })) {
    if (event.soldOut || isBengaluru(event) !== true || offCityReason(event)) continue;
    add(event.sourceUrl, event.title + ' Bengaluru');
  }
  return [...urls];
}

// A result or calendar card supplies only the URL. The event must stand on
// its own on the official edition page. Unstructured pages go to review.
export function readEdition(html: string, url: string, now: Date): RawEvent[] {
  const $ = load(html);
  $('script,style,nav,footer,noscript').remove();
  if (CLOSED.test($('body').text().replace(/\s+/g, ' '))) return [];
  const events = rawEventsFromHtml(html, { baseUrl: url, source: 'company' });
  const matches = new Map<string, RawEvent>();
  for (const event of events) {
    const canonical = cleanLink(event.sourceUrl, url);
    if (!canonical || key(canonical) !== key(url)) continue;
    // AIM edition pages refer to the publisher by JSON-LD @id. Resolve only
    // this exact reference on known first-party pages. All gates still apply.
    if (event.organizer === 'https://aim.media/#organization' &&
        editionHosts['Analytics India Magazine'].includes(host(new URL(url)))) {
      event.organizer = 'AIM Media House';
    }
    if (!event.organizer || event.soldOut || event.rawFormat === 'online' || cancelledGidsEdition(event)) continue;
    if (!event.venue?.trim() || UNKNOWN_VENUE.test(event.venue.trim())) continue;
    if (!isBengaluru(event) || offCityReason(event)) continue;
    if (istDayKey(event.startDateTime) <= istDayKey(now)) continue;
    if (event.endDateTime && event.endDateTime < event.startDateTime) continue;
    const copy = event.title + ' ' + event.description;
    if (!TECH.test(copy) || CLOSED.test(copy)) continue;
    if (/@|https?:|www\.|\+91[\s-]*\d/i.test([copy, event.venue, event.organizer, event.address].join(' '))) continue;
    // The edition site's JSON-LD abbreviates the conference. Use its full
    // title for matching the reviewed listing, never for satellite sessions.
    const year = istDayKey(event.startDateTime).slice(0, 4);
    if (key(url) === MLDS + 'ai-conference-bangalore-' + year && event.title === 'MLDS ' + year + ' Bengaluru') {
      event.title = 'Machine Learning Developers Summit (MLDS) Bengaluru ' + year;
    }
    matches.set(rawOccurrenceKey(event), {
      ...event, sourceUrl: url, sourceEventId: undefined, applyLink: url,
      onlineLink: undefined, imageUrl: undefined, isFree: event.isFree ?? null,
    });
  }
  // Ambiguous multi-session pages need a human to select the right occurrence.
  return matches.size === 1 ? [...matches.values()] : [];
}

export interface FlagshipReport {
  provider: string;
  planned: number;
  attempted: number;
  failed: number;
  searchErrors?: string[];
  news?: NewsCoverage;
  directories?: { planned: number; completed: number; leads: number };
  alternateCalendars?: string[];
  retries?: number;
  calendars: number;
  failedCalendars: number;
  unavailable: string[];
  editions: number;
  failedEditions: number;
  review: string[];
}

export async function discoverFlagships(now: Date, focus: Focus, enabled: (url: string) => boolean) {
  const startedAt = new Date();
  const active = sources.filter(s => (!focus.company || s.name === focus.company) &&
    (!s.calendar || enabled(s.calendar)));
  const calendars = active.filter(s => s.calendar && !focus.venue);
  const review = new Set<string>();
  const pending = new Map<string, Source>();
  function queue(url: string, source?: Source) {
    if (!enabled(url)) return;
    if (source && trusted(source, url)) pending.set(url, source);
    else review.add(url);
  }

  const recovered: string[] = [];
  const reasons = new Map<string, string>();
  const [pages, results] = await Promise.all([
    mapPool(calendars, 5, async source => {
      const alternate = alternateCalendars[source.name];
      const read = async (url: string) => {
        const page = await readPage(source, url);
        const links = prioritizeEditions(calendarLinks(page.html, page.url), now);
        // The generic AIM directory interleaves historical posts and other cities
        // with the official event sites. Don't spend the four reads on old posts.
        if (page.url === 'https://aim.media/discover-events') {
          const direct = (link: string) => Number(new URL(link).hostname.endsWith('.analyticsindiamag.com'));
          return links.filter(link => !/[-/]hyderabad\b/i.test(link)).sort((a, b) => direct(b) - direct(a));
        }
        return links;
      };
      // Use the current canonical GitLab URL directly. The old host only redirects.
      const preferred = source.name === 'GitLab' && alternate && enabled(alternate) ? alternate : source.calendar!;
      try {
        return await read(preferred);
      } catch (error) {
        const reason = error instanceof Error ? error.message : '';
        reasons.set(source.name, /^(?:HTTP \d{3}|oversize|not HTML)$/.test(reason) ? reason : 'unavailable');
        if (!alternate || alternate === preferred || !enabled(alternate)) return null;
        const links = await read(alternate);
        recovered.push(source.name);
        return links;
      }
    }),
    searchFlagships({ now, ...focus, newsFallback: true }),
  ]);
  for (const [i, links] of pages.entries()) {
    let followed = 0;
    for (const link of links ?? []) {
      if (!enabled(link) || pending.has(link)) continue;
      if (trusted(calendars[i], link) && followed++ < 4) queue(link, calendars[i]);
      else review.add(link);
    }
  }
  // The broad web sweep can be throttled on shared runners. Read the two
  // publishers' own directories independently. Neither a directory nor Bing
  // counts toward the primary provider's successful searches.
  let directories: FlagshipReport['directories'];
  if (results.failed && !focus.venue) {
    const backup: Source[] = [];
    const aim = active.find(s => s.name === 'Analytics India Magazine');
    if (aim && enabled(MLDS)) backup.push({ ...aim, calendar: MLDS });
    if (!focus.company && enabled(LINUX_FOUNDATION)) backup.push({
      name: 'Linux Foundation', calendar: LINUX_FOUNDATION, hosts: new Set(['events.linuxfoundation.org']),
    });
    if (backup.length) {
      directories = { planned: backup.length, completed: 0, leads: 0 };
      for (const source of backup) {
        const url = source.calendar!;
        pending.delete(url);
        try {
          const page = await readPage(source, url);
          if (page.url !== url) throw new Error('Unexpected directory redirect');
          const links = prioritizeEditions(calendarLinks(page.html, url), now);
          directories.completed++;
          for (const link of links) {
            if (pending.has(link) || !enabled(link)) continue;
            if (directories.leads < 8) queue(link, source);
            else review.add(link);
            directories.leads++;
          }
        } catch { review.add(url); }
      }
    }
  }
  // Search result hosts outside the manually reviewed set never trigger HTTP.
  let budget = 20;
  for (const url of results.urls) {
    const source = active.find(s => trusted(s, url));
    if (source?.calendar && key(url) === key(source.calendar)) continue;
    if (source && budget > 0) {
      queue(url, source);
      budget--;
    } else if (enabled(url)) review.add(url);
  }

  const jobs = [...pending];
  const editions = await mapPool(jobs, 5, async ([url, source]) => {
    const page = await readPage(source, url);
    if (!enabled(page.url) || (source.calendar && key(page.url) === key(source.calendar))) return [];
    return readEdition(page.html, page.url, now);
  });
  const events = new Map<string, RawEvent>();
  for (const [i, rows] of editions.entries()) {
    const url = jobs[i][0];
    if (!rows?.length) review.add(url);
    else {
      review.delete(url);
      // Keep the publisher's clock. reviewedEditionFor binds a matching
      // organizer URL and local day to the existing reviewed row at ingest.
      for (const row of rows) events.set(rawOccurrenceKey(row), row);
    }
  }
  const unavailable = calendars.filter((_, index) => !pages[index])
    .map(source => source.name + ' (' + (reasons.get(source.name) ?? 'unavailable') + ')');
  const failedCalendars = unavailable.length;
  const failedEditions = editions.filter(page => !page).length;
  const { provider, attempted, planned, failed, searchErrors, retries } = results;
  const report: FlagshipReport = {
    provider, attempted, planned, failed, searchErrors, retries,
    news: results.news, directories, alternateCalendars: recovered.sort(),
    calendars: calendars.length, failedCalendars, unavailable,
    editions: editions.length, failedEditions, review: [...review].sort(),
  };
  const errors: string[] = [];
  if (report.failed || report.attempted < report.planned) {
    errors.push('Incomplete public search coverage' + (searchErrors?.length ? ' (' + searchErrors.join(', ') + ')' : ''));
  }
  if (failedCalendars) errors.push(failedCalendars + ' unavailable organizer calendars');
  if (directories && directories.completed !== directories.planned) errors.push('Incomplete backup directory coverage');
  if (failedEditions) errors.push(failedEditions + ' unavailable edition pages');
  const result: ScrapeResult = {
    sourceId: 'flagship-search', label: 'Company and venue discovery',
    startedAt, durationMs: Date.now() - startedAt.getTime(), events: [...events.values()], errors,
  };
  return { result, report };
}
