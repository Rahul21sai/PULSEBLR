import { BENGALURU_COMPANIES } from '../companies/bengaluru';
import { BENGALURU_VENUES } from '../companies/venues';
import { dayKeyIST } from '../format';

type SearchOptions = { now: Date; company?: string; venue?: string };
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

async function searchPage(query: string, key: string | undefined): Promise<string[]> {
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
  const res = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error('Search provider unavailable');
  const body = await res.json();
  // GDELT can return {} for no matches. Brave may omit the web section
  // while echoing the original query. Neither should end the day's rotation.
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid search response');
  if (!key && Object.keys(body).length === 0) return [];
  if (key && body.type === 'search' && body.query?.original === query && body.web == null) return [];
  const results = key ? body?.web?.results : body?.articles;
  if (!Array.isArray(results)) throw new Error('Invalid search response');
  const urls: string[] = [];
  for (const row of results.slice(0, MAX_RESULTS)) {
    if (typeof row?.url !== 'string' || (key && row.url.includes(key))) continue;
    const clean = cleanSearchUrl(row.url);
    if (clean) urls.push(clean);
  }
  return urls;
}

export async function searchFlagships(options: SearchOptions) {
  const queries = planFlagshipQueries(options);
  const key = process.env.BRAVE_SEARCH_API_KEY?.trim();
  const provider = key ? 'brave' : 'gdelt';
  const interval = key ? 1100 : 5200;
  const urls = new Set<string>();
  let attempted = 0;
  let failed = 0;
  let nextStart = 0;
  for (const query of queries.slice(0, MAX_QUERIES)) {
    const wait = nextStart - Date.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    nextStart = Date.now() + interval;
    attempted++;
    try {
      for (const url of await searchPage(query, key)) urls.add(url);
    } catch {
      failed++;
      break;
    }
  }
  return { provider, attempted, planned: queries.length, failed, urls: [...urls] };
}
