import { safeFetch } from '../../security/safe-fetch';
import { rawEventsFromHtml } from './jsonld';
import { stripHtml } from './text';

export interface TicketListing {
  title: string;
  startDateTime: Date;
  sourceUrl: string;
  source: string;
  soldOut?: boolean;
  registrationState?: 'closed' | 'waitlist';
  registrationCheckedAt?: Date;
}

type Availability = 'open' | 'closed' | 'soldOut' | 'waitlist';

// Only public detail pages. Never fetch a registration link, user-provided
// redirect, invite, tracking parameter or organization directory.
export function ticketPage(url: string): string | undefined {
  const clean = url.split(/[?#]/, 1)[0].replace(/\/$/, '');
  if (/^https:\/\/(?:lu\.ma|luma\.com)\/[\w-]+$/.test(clean) ||
      /^https:\/\/(?:www\.)?eventbrite\.(?:in|com)\/e\/[\w-]+-tickets-\d+$/.test(clean) ||
      /^https:\/\/globalai\.community\/e\/[\w-]+$/.test(clean)) return clean;
}

function identity(url: string) {
  return ticketPage(url)?.replace('https://lu.ma/', 'https://luma.com/')
    .replace(/^https:\/\/(?:www\.)?eventbrite\.(?:in|com)\/e\/[\w-]+-tickets-/, 'eventbrite:');
}

// Luma replaces short codes with branded slugs. Both paths must stay
// on Luma and the destination Event must still match title and instant.
function sameProviderPage(from: string, to: string) {
  const a = identity(from);
  const b = identity(to);
  return !!a && !!b && (a === b || (a.startsWith('https://luma.com/') && b.startsWith('https://luma.com/')));
}

const normalize = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

const OUTGEEK_TICKET_TITLE = 'Women in Tech Bengaluru - OutGeekWomen';

// The organizer and the ticket desk use different names for this occurrence.
// Require both the immutable ticket ID and the exact start before resolving it.
export function ticketTitle(row: Pick<TicketListing, 'sourceUrl' | 'title' | 'startDateTime'>): string {
  if (identity(row.sourceUrl) === 'eventbrite:1330268963279' &&
      +row.startDateTime === Date.parse('2027-06-03T18:00:00+05:30') &&
      normalize(row.title) === 'women in tech bengaluru · outgeek women in tech') return OUTGEEK_TICKET_TITLE;
  return row.title;
}

export function readTicketStatus(row: TicketListing, body: string, finalUrl: string): Availability | undefined {
  const id = identity(finalUrl);
  if (!id || !sameProviderPage(row.sourceUrl, finalUrl)) return;
  const text = normalize(stripHtml(body));
  if (id.startsWith('https://globalai.community/')) {
    // Global AI has no Event schema. Match the event header and the published
    // local start together, not the site's sidebar of other chapter events.
    const local = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(row.startDateTime).replace(',', '').replace(' at ', ' ').toLowerCase();
    if (!text.startsWith(normalize(row.title)) || !text.includes(local)) return;
    if (text.includes('registration closed about this event')) return 'closed';
    if (/\b(?:register now|register for this event|register) about this event\b/.test(text)) return 'open';
    return;
  }
  const matches = rawEventsFromHtml(body, { source: row.source, baseUrl: finalUrl })
    .filter(event => identity(event.sourceUrl) === id && normalize(ticketTitle(event)) === normalize(ticketTitle(row)) &&
      !event.dateOnlyStart && +event.startDateTime === +row.startDateTime);
  if (matches.length !== 1 || matches[0].soldOut === undefined) return;
  // A single sold-out tier doesn't close a mixed ticket inventory. Only
  // refine the reason after the listing itself has reported SoldOut.
  if (!matches[0].soldOut) return 'open';
  if (id.startsWith('eventbrite:')) {
    return /\bsales ended (?:share this event|report this event)\b|\breport this event sales ended\b/.test(text)
      ? 'closed' : 'soldOut';
  }
  if (text.includes('registration event full') && text.includes('join waitlist')) return 'waitlist';
  if (text.includes('registration registration closed')) return 'closed';
  return 'soldOut';
}

export async function checkTicket(row: TicketListing): Promise<Availability | undefined> {
  const url = ticketPage(row.sourceUrl);
  if (!url) return;
  try {
    const page = await safeFetch(url, { timeoutMs: 7000, allowRedirect: u => sameProviderPage(url, u.href) });
    if (page.status === 200 && !page.truncated) return readTicketStatus(row, page.body, page.finalUrl);
  } catch {
    // Failed requests reveal nothing about ticket inventory.
  }
}

// An independently reviewed sales notice for a single ticket occurrence.
// Eventbrite can refuse the runner. Never replay over a later live observation.
export function reviewedNotice(row: TicketListing): Availability | undefined {
  if (!row.registrationCheckedAt && identity(row.sourceUrl) === 'eventbrite:1330268963279' &&
      +row.startDateTime === Date.parse('2027-06-03T18:00:00+05:30') &&
      ticketTitle(row) === OUTGEEK_TICKET_TITLE) return 'closed';
}

export function ticketChange(row: TicketListing, status?: Availability) {
  if (!status) return;
  const soldOut = status !== 'open';
  const state = status === 'closed' || status === 'waitlist' ? status : undefined;
  // Record the first confirmed reopening, even if a directory also reports
  // availability. That prevents fallback evidence from closing it again.
  if (Boolean(row.soldOut) === soldOut && row.registrationState === state &&
      (row.registrationCheckedAt || (!soldOut && !reviewedNotice(row)))) return;
  return { soldOut, registrationState: state };
}
