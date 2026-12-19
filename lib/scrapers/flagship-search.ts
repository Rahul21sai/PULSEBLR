import { load } from 'cheerio';
import { safeFetch } from '../security/safe-fetch';
import { BENGALURU_COMPANIES } from '../companies/bengaluru';
import { BENGALURU_VENUES } from '../companies/venues';
import { dayKeyIST } from '../format';
import { retryAfterMs } from '../llm/throttle';

type SearchOptions = { now: Date; company?: string; venue?: string; newsFallback?: boolean };
type SearchTarget = { name: string; aliases?: string[] };

const ROTATION_DAYS = 14;
const MAX_QUERIES = 20;
const MAX_RESULTS = 12;
const CITY = '(Bengaluru OR Bangalore OR BLR)';
const EVENTS = '(summit OR conference OR "developer day" OR "tech forum" OR hackathon)';

// GDELT rejects two-letter keywords and nested OR groups. Use the regional
// company name for short brands, and quote multi-word and punctuated names.
function phrase(name: string): string {
  const term = name.replace(/[()"|]/g, ' ').replace(/\s+/g, ' ').trim();
  if (term.length < 3) return '"' + term + ' India"';
  return /^[a-z0-9]+$/i.test(term) ? term : '"' + term + '"';
}

function groupedQueries(names: string[], context: string): string[] {
  const terms = new Set(names.map(phrase));
  const queries: string[] = [];
  let group: string[] = [];
  function query(names: string[]) {
    const selector = names.length === 1 ? names[0] : '(' + names.join(' OR ') + ')';
    return selector + ' ' + context;
  }
  for (const term of terms) {
    if (group.length && (group.length >= 10 || query([...group, term]).length > 245)) {
      queries.push(query(group));
      group = [];
    }
    group.push(term);
  }
  if (group.length) queries.push(query(group));
  return queries;
}

function names({ name, aliases = [] }: SearchTarget) {
  return [name, ...aliases];
}

/** Same IST day, same searches. Partition complete queries so the last names
 * in a growing registry get the same coverage as the first. */
export function planFlagshipQueries({ now, company, venue }: SearchOptions): string[] {
  const key = dayKeyIST(now);
  const year = Number(key.slice(0, 4));
  const local = CITY + ' (' + year + ' OR ' + (year + 1) + ')';
  const context = local + ' ' + EVENTS;
  if (company !== undefined && venue !== undefined) return [];
  if (company !== undefined) {
    const host = BENGALURU_COMPANIES.find(row => row.name === company);
    return host ? groupedQueries(names(host), context) : [];
  }
  if (venue !== undefined) {
    const place = BENGALURU_VENUES.find(row => row.name === venue);
    if (!place) return [];
    // Common room names such as Grand Ballroom need their own venue beside them.
    const roomContext = phrase(place.name) + ' ' + CITY + ' ' + EVENTS;
    return [...groupedQueries(names(place), context), ...groupedQueries(place.rooms ?? [], roomContext)];
  }

  const day = Date.parse(key + 'T00:00:00Z') / 86_400_000;
  const scheduled = (_: string, index: number) => index % ROTATION_DAYS === day % ROTATION_DAYS;
  // A search for the brand already matches the same brand followed by "India".
  const companies = BENGALURU_COMPANIES.flatMap(row =>
    names(row).filter(name => name.toLowerCase() !== row.name.toLowerCase() + ' india'));
  return [
    ...groupedQueries(companies, context).filter(scheduled),
    ...groupedQueries(BENGALURU_VENUES.flatMap(names), context).filter(scheduled),
    local + ' (ballroom OR convention OR hotel) (engineering OR cloud OR developer OR technology OR semiconductor) (summit OR conference OR expo OR forum)',
    CITY + ' ("developer days" OR flagship OR roadshow OR "world tour" OR "tech festival" OR "demo day" OR "founder demo days") (tech OR developer OR startup OR founders OR engineering OR cloud)',
  ];
}

const excludedHosts = [
  'localhost', 'local', 'internal', 'home', 'lan', 'invalid', 'test', 'onion', 'localtest.me', 'nip.io', 'sslip.io',
  'office.com', 'office365.com', 'outlook.com', 'outlook.live.com', 'sharepoint.com', 'login.microsoftonline.com',
  'mail.google.com', 'meet.google.com', 'docs.google.com', 'teams.microsoft.com', 'teams.live.com', 'zoom.us',
  'webex.com', 'wa.me', 'whatsapp.com', 'bit.ly', 't.co', 'aka.ms', 'tinyurl.com', 'forms.gle',
];
const privatePath = /(?:^|\/)(?:join|meetings?|tickets?|qr|qrcode|rsvp|register|registration|checkout|attendees?|dashboard|account|login|sign-?in|oauth|auth|invites?|private|token|unsubscribe|mail|inbox|redirect|track|thanks|thank-you)(?:[./_-]|$)/i;
const tracking = /^(?:utm_[a-z_]+|fbclid|gclid|msclkid|_gl|_ga|mc_cid|mc_eid|ref|referrer)$/i;

/** Screen untrusted links before reporting them. The eventual page fetch
 * still needs safeFetch for DNS and redirect checks. */
export function cleanSearchUrl(value: string): string | undefined {
  if (!/^https:\/\//i.test(value) || /[\s\\]/.test(value) || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.port) return;
    if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(url.hostname)) return;
    if (excludedHosts.some(host => url.hostname === host || url.hostname.endsWith('.' + host))) return;
    // An unknown parameter may be the edition ID or a private credential.
    // Dropping it would silently point at a different page.
    for (const name of url.searchParams.keys()) if (!tracking.test(name)) return;
    const path = decodeURIComponent(url.pathname);
    if (privatePath.test(path) || /[@%\\?#;=]|[A-Za-z0-9_]{32,}/.test(path)) return;
    return url.origin + url.pathname;
  } catch {
    return;
  }
}

type SearchFailure = {
  reason: string;
  action: 'stop' | 'skip' | 'retry';
  delayMs?: number;
};

function httpFailure(res: Response): SearchFailure {
  const reason = 'HTTP ' + res.status;
  // A bad query need not spoil unrelated searches. Credentials, throttles
  // and other permanent provider errors should stop the run for this API.
  if (res.status === 400 || res.status === 422) return { reason, action: 'skip' };
  // Only retry a throttle when the provider explicitly gives us a short retry window.
  // Ambiguous, absent and long delays end the search sweep, preserving calendar intake.
  if (res.status === 429) {
    const header = res.headers.get('retry-after')?.trim();
    if (!header || !(/^\d+$/.test(header) || /GMT$/i.test(header) && Number.isFinite(Date.parse(header)))) {
      return { reason, action: 'stop' };
    }
    const delayMs = retryAfterMs(header, 0, 20_001);
    if (delayMs > 0 && delayMs <= 20_000) return { reason, action: 'retry', delayMs };
    return { reason, action: 'stop' };
  }
  if (res.status === 408 || res.status >= 500) {
    // Never shorten a long Retry-After just to fit this runner's budget.
    const delayMs = retryAfterMs(res.headers.get('retry-after'), 0, 20_001);
    if (delayMs <= 20_000) return { reason, action: 'retry', delayMs };
  }
  return { reason, action: 'stop' };
}

async function searchPage(query: string, key: string | undefined): Promise<string[] | SearchFailure> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  let url: URL;
  if (key) {
    url = new URL('https://api.search.brave.com/res/v1/web/search');
    headers['X-Subscription-Token'] = key;
    url.search = new URLSearchParams({
      q: query, country: 'IN', count: String(MAX_RESULTS), spellcheck: 'false', result_filter: 'web',
    }).toString();
  } else {
    url = new URL('https://api.gdeltproject.org/api/v2/doc/doc');
    url.search = new URLSearchParams({
      query, mode: 'artlist', format: 'json', maxrecords: String(MAX_RESULTS), timespan: '21d', sort: 'datedesc',
    }).toString();
  }

  // Fixed API hosts only. Never forward a subscription header on redirect,
  // and stop on throttling instead of applying the scraper's usual retries.
  // GDELT full-text searches can exceed 8s. Keep the existing request cap
  // and stop after two consecutive failures, even with the longer deadline.
  const res = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(key ? 8000 : 15000) });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    return httpFailure(res);
  }
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    // GDELT can respond with plain text and HTTP 200. Only return fixed
    // labels. Never put a response body, query or thrown message into logs.
    if (!key && /limit requests|rate limit|too many requests/i.test(text)) {
      return { reason: 'rate limited', action: 'stop' };
    }
    if (!key && /query|keyword|phrase|syntax/i.test(text)) {
      return { reason: 'query rejected', action: 'skip' };
    }
    return { reason: 'non-JSON response', action: 'skip' };
  }
  // GDELT can return {} for no matches. Brave may omit the web section
  // while echoing the original query. Neither should end the day's rotation.
  const invalid: SearchFailure = { reason: 'invalid search response', action: 'skip' };
  if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid;
  if (!key && Object.keys(body).length === 0) return [];
  if (key && body.type === 'search' && body.query?.original === query && body.web == null) return [];
  const results = key ? body?.web?.results : body?.articles;
  if (!Array.isArray(results)) return invalid;
  const urls: string[] = [];
  for (const row of results.slice(0, MAX_RESULTS)) {
    if (typeof row?.url !== 'string' || (key && row.url.includes(key))) continue;
    const clean = cleanSearchUrl(row.url);
    if (clean) urls.push(clean);
  }
  return urls;
}

// News articles are leads, never event records. Unwrap only Bing's public
// RSS link shape locally. Never follow a tracking URL or forward credentials.
function newsLink(value: string): string | undefined {
  try {
    const link = new URL(value);
    if (link.hostname === 'www.bing.com' || link.hostname === 'bing.com') {
      if (!/^https?:$/.test(link.protocol) || link.port || link.username || link.password ||
          link.pathname !== '/news/apiclick.aspx' || link.searchParams.getAll('url').length !== 1) return;
      value = link.searchParams.get('url')!;
    }
    return cleanSearchUrl(value);
  } catch {
    return;
  }
}

export function newsLeads(xml: string, now: Date): string[] {
  const $ = load(xml, { xml: true });
  if ($('rss > channel').length !== 1 || !xml.trimEnd().endsWith('</rss>')) {
    throw new Error('Invalid news feed');
  }
  const urls = new Set<string>();
  $('rss > channel > item').slice(0, MAX_RESULTS).each((_, item) => {
    const text = $(item).children('title,description').text();
    if (!/\b(?:bengaluru|bangalore)\b/i.test(text) ||
        !/\b(?:summit|conference|hackathon|devfest|expo|developer days?|roadshow|tech fest(?:ival)?)\b/i.test(text) ||
        !/\b(?:ai|cloud|tech(?:nology)?|cybersecurity|semiconductor|developers?|software|engineering|startup[s]?|deeptech|robotics|hackathon|devfest)\b/i.test(text)) return;
    const stamp = Date.parse($(item).children('pubDate').text());
    if (!Number.isFinite(stamp) || stamp < +now - 21 * 86400000 || stamp > +now + 86400000) return;
    const url = newsLink($(item).children('link').first().text().trim());
    if (url) urls.add(url);
  });
  return [...urls];
}

export interface NewsCoverage {
  planned: number;
  completed: number;
  leads: number;
  failure?: string;
}

async function newsBackup(options: SearchOptions, budget: number, urls: Set<string>): Promise<NewsCoverage> {
  // RSS uses plain phrases. Long boolean DOC queries produced empty feeds.
  const name = options.company ?? options.venue;
  const queries = (name ? [name + ' Bengaluru tech conference', name + ' Bangalore summit']
    : ['Bengaluru tech conference', 'Bangalore developer summit', 'Bengaluru hackathon', 'Bengaluru AI summit']
  ).slice(0, budget);
  const coverage: NewsCoverage = { planned: queries.length, completed: 0, leads: 0 };
  for (const q of queries) {
    if (coverage.completed) await new Promise(resolve => setTimeout(resolve, 2000));
    const url = new URL('https://www.bing.com/news/search');
    url.search = new URLSearchParams({ q, format: 'rss', mkt: 'en-IN' }).toString();
    try {
      const response = await safeFetch(url.href, {
        timeoutMs: 12000, accept: 'application/rss+xml,application/xml', allowRedirect: () => false,
      });
      if (response.status !== 200 || response.truncated) {
        coverage.failure = response.truncated ? 'truncated response' : 'HTTP ' + response.status;
        break;
      }
      const leads = newsLeads(response.body, options.now);
      coverage.completed++;
      for (const link of leads) {
        if (urls.has(link)) continue;
        urls.add(link);
        coverage.leads++;
      }
    } catch {
      coverage.failure = 'unavailable or invalid RSS';
      break;
    }
  }
  return coverage;
}

export async function searchFlagships(options: SearchOptions) {
  const queries = planFlagshipQueries(options);
  const key = process.env.BRAVE_SEARCH_API_KEY?.trim();
  const provider = key ? 'brave' : 'gdelt';
  const interval = key ? 1100 : 5200;
  const urls = new Set<string>();
  const searchErrors: string[] = [];
  let attempted = 0;
  let retries = 0;
  let consecutiveFailures = 0;
  let nextStart = 0;
  async function request(query: string): Promise<string[] | SearchFailure> {
    const wait = nextStart - Date.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    nextStart = Date.now() + interval;
    try {
      const page = await searchPage(query, key);
      if (!Array.isArray(page) && page.delayMs) nextStart = Math.max(nextStart, Date.now() + page.delayMs);
      return page;
    } catch (err) {
      const timeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      return { reason: timeout ? 'timeout' : 'network error', action: 'retry' };
    }
  }

  let retriedThrottle = false;
  for (const query of queries.slice(0, MAX_QUERIES)) {
    attempted++;
    let page = await request(query);
    // One paced retry per transient failure, at most two in a run. Preserve
    // the 20-request budget and a slot for every planned query.
    if (!Array.isArray(page) && page.action === 'retry' && retries < Math.min(2, MAX_QUERIES - queries.length) &&
        !(retriedThrottle && page.reason === 'HTTP 429')) {
      if (page.reason === 'HTTP 429') retriedThrottle = true;
      if (!key && page.reason === 'timeout') nextStart = Math.max(nextStart, Date.now() + interval);
      retries++;
      page = await request(query);
    }
    if (!Array.isArray(page)) {
      searchErrors.push('query ' + attempted + ': ' + page.reason);
      consecutiveFailures++;
      if (page.action === 'stop' || page.reason === 'HTTP 429' || consecutiveFailures >= 2) break;
      continue;
    }
    consecutiveFailures = 0;
    for (const url of page) urls.add(url);
  }
  const budget = MAX_QUERIES - attempted - retries;
  // The fixed public RSS endpoint never receives a Brave header or API query.
  // A failed subscription mustn't leave a runner with less coverage than GDELT.
  const news = options.newsFallback && searchErrors.length && budget > 0
    ? await newsBackup(options, budget, urls) : undefined;
  return { provider, attempted, planned: queries.length, failed: searchErrors.length,
    urls: [...urls], searchErrors, retries, ...(news && { news }) };
}
