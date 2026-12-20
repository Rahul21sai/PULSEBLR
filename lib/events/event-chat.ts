import { COMPANIES } from '../companies/registry';
import { textMentionsCompany } from '../companies/resolve';
import type { FeedEvent } from '../event-types';
import { dayKeyIST, dayKeyOffsetIST, fullDateIST, hasEnded, timeIST } from '../format';
import { resolveArea } from '../scrapers/core/geo';
import { AREA_CHOICES, DAY_LABELS } from './relevance';
import { resolveDayWindow } from './query';
import { registrationStatus } from './registration';
import { startTimeKnown } from './time-known';
import { parseChatTime } from './event-chat-time';

export type EventChatEvent = Pick<FeedEvent, '_id' | 'title' | 'startDateTime'> & Partial<FeedEvent>;
type Answer = { reply: string; events: EventChatEvent[]; suggestions: string[] };
type Window = { from: string; until: string; label: string };
type Category = { name: string; pattern: RegExp };
type Filters = {
  dates?: Window;
  period?: 'morning' | 'afternoon' | 'evening';
  start?: { after?: number; before?: number };
  format?: FeedEvent['format'];
  area?: string;
  company?: string;
  free?: boolean;
  food?: boolean;
  flagship?: boolean;
  topic?: Category;
  kind?: Category;
  words?: string[];
  order?: 'soonest' | 'popular' | 'connections';
};

const PAGE = 4;
const STARTERS = ['Free events this weekend', 'AI meetups', 'Online workshops'];
const TOPICS: Category[] = [
  { name: 'AI/ML', pattern: /\b(?:ai ml|artificial intelligence|machine learning|ai|ml)\b/ },
  { name: 'Data/Analytics', pattern: /\b(?:data analytics|data science|analytics|data)\b/ },
  { name: 'Cloud/DevOps', pattern: /\b(?:cloud devops|cloud|devops)\b/ },
  { name: 'Web/Mobile', pattern: /\b(?:web mobile|web development|mobile development|web|mobile)\b/ },
  { name: 'Cybersecurity', pattern: /\b(?:cyber ?security|security)\b/ },
  { name: 'Open Source', pattern: /\b(?:open source|foss|oss)\b/ },
  { name: 'Hardware/Robotics', pattern: /\b(?:hardware robotics|hardware|robotics)\b/ },
  { name: 'Blockchain/Web3', pattern: /\b(?:blockchain web3|blockchain|web3)\b/ },
  { name: 'Gaming/XR', pattern: /\b(?:gaming xr|gaming|xr)\b/ },
];
const KINDS: Category[] = [
  { name: 'Meetup', pattern: /\bmeet ?ups?\b/ },
  { name: 'Workshop', pattern: /\bworkshops?\b/ },
  { name: 'Hackathon', pattern: /\bhackathons?\b/ },
  { name: 'Conference', pattern: /\b(?:conferences?|summits?)\b/ },
  { name: 'Startup/Founders', pattern: /\b(?:startups?|founders?)\b/ },
  { name: 'Career/Hiring', pattern: /\b(?:careers?|hiring|jobs?)\b/ },
  { name: 'Product/Design', pattern: /\b(?:product design|product|design)\b/ },
];

function normal(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/\bc\+\+/g, 'cplusplus').replace(/\bc#/g, 'csharp')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Punctuation has already been normalized, so ISO dates arrive as "2026 12 22".
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';
const NAMED_DATE = new RegExp('\\b(?:' + MONTH + ' ' + DAY + '|' + DAY + ' (?:of )?' + MONTH + ')(?: (\\d{4}))?\\b');
const NAMED_MONTH = new RegExp('\\b' + MONTH + '(?: (\\d{4}))?\\b');
const monthNames = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');

function exactDate(text: string, now: Date) {
  const iso = text.match(/\b(\d{4}) (\d{1,2}) (\d{1,2})\b/);
  const named = text.match(NAMED_DATE);
  const today = dayKeyIST(now);
  if (!iso && !named) {
    const match = text.match(NAMED_MONTH);
    if (!match || /^may (?:i|we|you)\b/.test(text)) return;
    const month = monthNames.indexOf(match[1].slice(0, 3)) + 1;
    // An unqualified month still in progress means the current year.
    const year = Number(match[2] ?? today.slice(0, 4)) + Number(!match[2] && month < Number(today.slice(5, 7)));
    const from = year + '-' + String(month).padStart(2, '0') + '-01';
    const until = (year + Number(month === 12)) + '-' + String(month % 12 + 1).padStart(2, '0') + '-01';
    const label = match[1][0].toUpperCase() + match[1].slice(1) + ' ' + year;
    return { phrase: match[0], dates: resolveDayWindow(from) && { from, until, label } };
  }
  const phrase = iso?.[0] ?? named![0];
  const month = iso?.[2] ?? String(1 + monthNames.indexOf((named![1] || named![4]).slice(0, 3)));
  const day = iso?.[3] ?? (named![2] || named![3]);
  const year = iso?.[1] ?? named?.[5];
  const suffix = month.padStart(2, '0') + '-' + day.padStart(2, '0');
  // A January request in December means the coming January unless a year is explicit.
  const from = (year ?? Number(today.slice(0, 4)) + Number(suffix < today.slice(5))) + '-' + suffix;
  const bounds = resolveDayWindow(from);
  return { phrase, dates: bounds && { from, until: dayKeyIST(bounds.to), label: fullDateIST(bounds.from) } };
}

function dateRange(phrase: string, now: Date): Window {
  const day = (offset: number) => dayKeyOffsetIST(offset, now);
  // Compute weekday from the IST calendar date, independent of the server's locale.
  const dow = new Date(day(0) + 'T00:00:00Z').getUTCDay();
  const monday = 7 - ((dow + 6) % 7);
  const range = (start: number, days: number) =>
    ({ from: day(start), until: day(start + days), label: phrase });
  if (phrase === 'tomorrow') return range(1, 1);
  if (phrase === 'day after tomorrow') return range(2, 1);
  if (phrase === 'today' || phrase === 'tonight') return range(0, 1);
  if (phrase.endsWith('weekend')) {
    if (phrase === 'next weekend') return range(monday + 5, 2);
    return range(Math.max(0, monday - 2), Math.min(2, monday));
  }
  if (phrase === 'next week') return range(monday, 7);
  if (phrase === 'this week') return range(0, monday);
  if (phrase.endsWith('days')) return range(0, 7);
  const weekday = DAY_LABELS.findIndex(name => phrase.split(' ').at(-1)?.startsWith(name.toLowerCase()));
  const offset = (weekday - dow + 7) % 7;
  return range(offset === 0 && phrase.startsWith('next ') ? 7 : offset, 1);
}

const WHEN = /\b(?:today|day after tomorrow|tomorrow|tonight|(?:this |next )?weekend|(?:this|next) week|next (?:7|seven) days|(?:next |this )?(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?))\b/;
const AREAS = [...AREA_CHOICES.map(name => [normal(name), name] as const),
  ['hsr', 'HSR Layout'], ['indira nagar', 'Indiranagar'], ['btm', 'BTM Layout'], ['orr', 'Outer Ring Road']];
const COMPANIES_BY_NAME = COMPANIES.flatMap(company =>
  [company.name, ...(company.aliases ?? [])].map(name => [normal(name), company.name] as const)
).sort(([a], [b]) => b.length - a.length);

// An AI turn is a patch, never a completed answer, Mongo filter or list of events.
// Replay the same validated patch for follow-ups without re-sending chat history.
export const chatChoices = {
  topic: TOPICS.map(item => item.name),
  kind: KINDS.map(item => item.name),
  area: AREA_CHOICES,
  format: ['online', 'offline', 'hybrid'],
  period: ['morning', 'afternoon', 'evening'],
  order: ['popular', 'connections', 'soonest'],
} as const;
export type ChatIntent = {
  [K in keyof typeof chatChoices]?: (typeof chatChoices)[K][number] | null;
} & {
  free?: boolean | null;
  food?: boolean | null;
  flagship?: boolean | null;
  from?: string | null;
  through?: string;
  company?: string | null;
  words?: string[] | null;
};

/** Both the provider's response and replayed client turns are untrusted. */
export function chatIntent(value: unknown, question: string): ChatIntent | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.keys(value).length) return null;
  const requestWords = normal(question).split(' ');
  const intent = value as ChatIntent;
  for (const [key, entry] of Object.entries(value)) {
    if (Object.hasOwn(chatChoices, key)) {
      const choices: readonly string[] = chatChoices[key as keyof typeof chatChoices];
      if (entry !== null && !choices.includes(entry)) return null;
    } else if (key === 'free' || key === 'food' || key === 'flagship') {
      if (entry !== null && typeof entry !== 'boolean') return null;
    } else if (key === 'company') {
      if (entry !== null && !COMPANIES.some(item => item.name === entry)) return null;
    } else if (key === 'words') {
      if (entry !== null && (!Array.isArray(entry) || !entry.length || entry.length > 5 ||
          !entry.every(word => typeof word === 'string' && word.length <= 40 && word && requestWords.includes(word)))) return null;
    } else if (key === 'from' || key === 'through') {
      if (entry === null && key === 'from') continue;
      if (typeof entry !== 'string' || !resolveDayWindow(entry)) return null;
    } else return null;
  }
  if (intent.through && (!intent.from || intent.through < intent.from)) return null;
  return intent;
}

function applyIntent(previous: Filters, intent: ChatIntent): Filters {
  const next = { ...previous };
  for (const key of ['format', 'area', 'company', 'free', 'food', 'flagship', 'order', 'period', 'words'] as const) {
    if (intent[key] === null) delete next[key];
    else if (intent[key] !== undefined) Object.assign(next, { [key]: intent[key] });
  }
  if (intent.area && previous.format === 'online' && !intent.format) delete next.format;
  if (intent.format === 'online') delete next.area;
  if (intent.topic !== undefined) {
    next.topic = TOPICS.find(item => item.name === intent.topic);
    if (!intent.words) delete next.words;
  }
  if (intent.kind !== undefined) next.kind = KINDS.find(item => item.name === intent.kind);
  if (intent.from === null) delete next.dates;
  if (intent.from) {
    const start = resolveDayWindow(intent.from)!;
    const end = resolveDayWindow(intent.through ?? intent.from)!;
    const label = fullDateIST(start.from) + (+start.from === +end.from ? '' : ' – ' + fullDateIST(end.from));
    next.dates = { from: intent.from, until: dayKeyIST(end.to), label };
  }
  return next;
}

// “List events on Jan 9” starts a new search. A bare date, “those events”,
// “only”, and any specific topic or location still refine the current search.
function isDateListing(text: string, phrase: string | undefined) {
  if (!phrase || !/\bevents?\b/.test(text)) return false;
  return !text.replace(phrase, ' ')
    .replace(/\b(?:on|the|for|of|in|all|any|please|can|you|show|me|list|find|give|what|which|are|there|events?|happening|tech|bengaluru|bangalore|blr)\b/g, '')
    .trim();
}

// Read explicit constraints from the original question on every replay. Even
// older model responses may contain a rough period or literal amenity words.
function explicitFilters(message: string) {
  const { rest, ...time } = parseChatTime(message);
  let text = normal(rest).replace(/\blist out\b/g, 'list').replace(/\bevetns\b/g, 'events');
  let food: boolean | null | undefined;
  const meal = /\b(?:any food status|no food preference|(?:without|no) food|(?:include[sd]?|provides?|serve[sd]?|with|including|offering) (?:free )?food(?! tech\b)(?: included| provided)?|(?:marked )?food (?:is )?(?:included|provided|served))\b/;
  text = text.replace(meal, phrase => {
    food = /status|preference/.test(phrase) ? null : !/^(?:without|no) /.test(phrase);
    return ' ';
  });
  const sort = /\b(?:(?:sort(?:ed)?|order(?:ed)?) by (?:start time|time|date|earliest|soonest|popularity|connections)|(?:earliest|soonest)(?: first)?|(?:in )?chronological order|chronologically|most (?:popular|attended)(?: first)?|best for (?:networking|connections))\b/;
  let order: Filters['order'];
  text = text.replace(sort, phrase => {
    order = /popular|attended/.test(phrase) ? 'popular' : /networking|connections/.test(phrase) ? 'connections' : 'soonest';
    return ' ';
  }).replace(/\s+/g, ' ').trim();
  const specific = time.after !== undefined || time.before !== undefined;
  const explicit = specific || time.clear || food !== undefined || order;
  if (!text && explicit) text = 'events';
  return { text, time, specific, food, order, explicit };
}

function refine(previous: Filters, text: string, now: Date): Filters {
  const next = { ...previous };
  let rest = ' ' + text + ' ';
  function take(pattern: RegExp) {
    const match = rest.match(pattern)?.[0];
    if (match) rest = rest.replace(match, ' ');
    return match;
  }
  function named(entries: readonly (readonly string[])[]) {
    const entry = entries.find(([term]) => term && rest.includes(' ' + term + ' '));
    if (entry) rest = rest.replace(' ' + entry[0] + ' ', ' ');
    return entry?.[1];
  }

  if (take(/\b(?:anywhere|all areas|any area|citywide)\b/)) delete next.area;
  if (take(/\b(?:any date|all dates|anytime)\b/)) { delete next.dates; delete next.period; delete next.start; }
  if (take(/\b(?:any price|all prices|include paid)\b/)) delete next.free;
  if (take(/\b(?:any format|all formats)\b/)) delete next.format;
  if (take(/\b(?:any topic|all topics)\b/)) { delete next.topic; delete next.words; }
  const when = take(WHEN);
  if (when) next.dates = dateRange(when, now);
  const period = take(/\b(?:mornings?|afternoons?|evenings?|after work)\b/);
  if (!when && /\bthis (?:morning|afternoon|evening)\b/.test(text)) next.dates = dateRange('today', now);
  if (period || when === 'tonight') {
    next.period = period?.startsWith('morning') ? 'morning' : period?.startsWith('afternoon') ? 'afternoon' : 'evening';
  }
  const price = take(/\b(?:free(?: of charge)?|no cost|paid)\b/);
  if (price) next.free = price !== 'paid';
  if (take(/\bflagships?\b/)) next.flagship = true;
  if (take(/\b(?:(?:most )?popular|most attended)\b/)) next.order = 'popular';
  if (take(/\b(?:soonest|earliest|chronological)\b/)) next.order = 'soonest';
  if (take(/\b(?:best for )?(?:networking|connections)\b/)) next.order = 'connections';

  const area = named(AREAS);
  if (area) {
    next.area = area;
    if (next.format === 'online') delete next.format;
  }
  const mode = take(/\b(?:in person|offline|on site|online|virtual|remote|hybrid)\b/);
  if (mode) {
    next.format = mode === 'hybrid' ? mode : /online|virtual|remote/.test(mode) ? 'online' : 'offline';
    if (next.format === 'online' && !area) delete next.area;
  }
  const company = named(COMPANIES_BY_NAME);
  if (company) next.company = company;
  const topic = TOPICS.find(item => item.pattern.test(rest));
  if (topic) {
    // “Machine learning developers … AI events” names the same topic twice.
    rest = rest.replace(new RegExp(topic.pattern, 'g'), ' ');
    next.topic = topic;
    delete next.words;
  }
  const kind = KINDS.find(item => take(item.pattern));
  if (kind) next.kind = kind;
  // Keep unknown nouns as required literal words. Never drop an unfamiliar
  // topic and quietly recommend unrelated listings.
  const words = rest.replace(/\b(?:a|an|the|this|those|are|is|what|s|where|which|i|can|would|you|we|me|some|any|all|there|show|give|find|suggest|recommend|list|looking|want|to|go|attend|meet (?:other|fellow)|developers?|anything|about|please|how|instead|only|just|for|of|on|from|by|at|near|around|in|with|and|hosted|organised|organized|best|top|coming|up|upcoming|happening|tech|technology|events?|sessions?|ones|bangalore|bengaluru|blr)\b/g, ' ')
    .trim().split(/\s+/).filter(Boolean);
  if (words.length) next.words = words;
  return next;
}

function matches(event: EventChatEvent, filters: Filters, now: Date) {
  const start = Date.parse(event.startDateTime);
  if (!event._id || !event.title.trim() || !Number.isFinite(start) || event.isTechEvent === false ||
      event.tags?.some(tag => tag === '__cancelled' || tag === '__postponed') || registrationStatus(event, now)) return false;
  const timed = startTimeKnown(event);
  if (event.endDateTime && !Number.isFinite(Date.parse(event.endDateTime))) return false;
  if (hasEnded(event.startDateTime, event.endDateTime, !timed, +now)) return false;
  const { dates, format, area, company, free, food, period, flagship, topic, kind, words } = filters;
  if (dates) {
    const day = dayKeyIST(start < +now ? now : event.startDateTime);
    const last = event.endDateTime ? dayKeyIST(event.endDateTime) : day;
    if (last < dates.from || day >= dates.until) return false;
  }
  if (period || filters.start) {
    if (!timed) return false;
    const [hours, minutes] = timeIST(event.startDateTime).split(':').map(Number);
    const hour = hours % 24;
    const minute = hour * 60 + minutes;
    if (filters.start && (minute < (filters.start.after ?? 0) || minute >= (filters.start.before ?? 1440))) return false;
    if (period && (hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening') !== period) return false;
  }
  if (free !== undefined && event.isFree !== free) return false;
  if (food !== undefined && event.hasFood !== (food ? 'yes' : 'no')) return false;
  if (format && event.format !== format) return false;
  if (flagship && event.tier !== 'flagship') return false;
  if (area && normal(event.area || resolveArea(event) || '') !== normal(area)) return false;
  if (company && !event.companies?.includes(company) && !textMentionsCompany(event.organizer ?? '', company)) return false;
  const subject = normal([event.title, ...(event.tags ?? [])].join(' '));
  for (const facet of [topic, kind]) {
    if (facet && !event.category?.includes(facet.name) && !facet.pattern.test(subject)) return false;
  }
  if (words) {
    const tokens = new Set(normal([subject, event.area, event.venue, event.address, event.organizer,
      ...(event.companies ?? []), ...(event.category ?? [])].join(' ')).split(' '));
    if (!words.every(word => tokens.has(word))) return false;
  }
  return true;
}

function startLabel({ after, before }: NonNullable<Filters['start']>) {
  const clock = (n: number) => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
  if (after !== undefined && before === after + 1) return 'Starts at ' + clock(after) + ' IST';
  return [after !== undefined && 'at or after ' + clock(after), before !== undefined && 'before ' + clock(before)]
    .filter(Boolean).join(' and ') + ' IST';
}

function summary(filters: Filters) {
  const { free, format, topic, kind, area, company, dates, period, flagship, words, order } = filters;
  return [free === undefined ? '' : free ? 'Free' : 'Paid', format === 'offline' ? 'In person' : format,
    filters.food === undefined ? '' : filters.food ? 'Food included' : 'No food provided',
    flagship && 'Flagship', topic?.name, kind?.name, words?.join(' '), company, area, dates?.label, period,
    filters.start && startLabel(filters.start),
    order === 'connections' ? 'Best for networking' : order].filter(Boolean).join(' · ');
}

/** Keep local and AI search on one matching, ranking and pagination path. */
export function searchEventChat(
  events: EventChatEvent[], messages: string[], now = new Date(), intents: (ChatIntent | null)[] = [],
): Answer {
  let filters: Filters = {};
  let page = 0;
  let searched = false;
  let tip = '';
  for (const [index, message] of messages.entries()) {
    const { text, time, specific, food, order, explicit } = explicitFilters(message);
    tip = '';
    const date = exactDate(text, now);
    const phrase = date?.phrase ?? text.match(WHEN)?.[0];
    let intent = intents[index];
    if (intent?.words && explicit) {
      const remaining = new Set(text.split(' '));
      const words = intent.words.filter(word => remaining.has(word));
      intent = { ...intent, words: words.length ? words : undefined };
    }
    if (isDateListing(text, phrase)) {
      filters = {};
      // Accept just the date range from Claude. Ignore invented filters and
      // let the local parser handle missing dates or impossible calendar days.
      intent = intent?.from && (!date || date.dates?.from === intent.from)
        ? { from: intent.from, through: intent.through }
        : null;
      if (phrase === 'tonight') filters.period = 'evening';
    }
    if (intent) {
      filters = applyIntent(filters, intent);
      searched = true;
      page = 0;
    } else if (/[^\x20-\x7e]/.test(text)) {
      tip = 'Try asking in English, for example “Free AI meetups this weekend”.';
    } else if (!text || /^(?:hi|hello|hey|help|thanks|thank you)$/.test(text)) {
      tip = 'Ask me about Bengaluru tech events by topic, area, company, format or date.';
    } else if (/\b(?:book|register|tickets?|cancel|save|remind|email|send|rsvp|pay|subscribe)\b/.test(text)) {
      tip = 'I can find events. Open an event to save it or register with the organiser.';
    } else if (/\b(?:near me|nearby|my location)\b/.test(text)) {
      filters = refine(filters, text.replace(/\b(?:near me|nearby|my location)\b/g, ''), now);
      page = 0;
      tip = 'Which Bengaluru neighbourhood should I look in? Try “In Indiranagar”.';
    } else if (/\b(?:not|except|exclude|or|without)\b/.test(text)) {
      tip = 'Try one choice per filter, like “Online AI meetups” or “In-person workshops”.';
    } else if (/^(?:show |see |any |give me )?(?:more|next|next page|more events|more results)$/.test(text)) {
      if (searched) page++;
      else tip = 'What type of Bengaluru tech event should I search for first?';
    } else {
      page = 0;
      const query = text.replace(/^(?:start over|reset|clear filters|new search|all events)\b/, '').trim();
      if (query !== text) filters = {};
      if (date && !date.dates) {
        tip = 'That date isn’t on the calendar. Try a date like “22 December”.';
        continue;
      }
      const keywords = query.replace(/\b(?:that same date|the same day|same day|same budget|is fine|actually)\b/g, ' ');
      filters = refine(filters, date ? keywords.replace(date.phrase, '') : keywords, now);
      if (date?.dates) filters.dates = date.dates;
      searched = true;
    }
    if (specific || time.clear) {
      delete filters.period;
      if (specific) filters.start = time;
      else delete filters.start;
    } else if (filters.period || intent?.period === null) {
      delete filters.start;
    }
    if (food === null) delete filters.food;
    else if (food !== undefined) filters.food = food;
    if (order) filters.order = order;
  }
  if (tip || !messages.length) return { reply: tip || 'What kind of event are you looking for?', events: [], suggestions: [...STARTERS] };

  const score = (event: EventChatEvent) => filters.order === 'popular' ? event.attendeeCount ?? 0 :
    filters.order === 'soonest' ? 0 : event.connectionScore ?? 0;
  const seen = new Set<string>();
  const results = events.filter(event => matches(event, filters, now))
    .sort((a, b) => score(b) - score(a) || Date.parse(a.startDateTime) - Date.parse(b.startDateTime) || a._id.localeCompare(b._id))
    .filter(event => {
      const occurrence = normal(event.title) + '|' + Date.parse(event.startDateTime);
      if (seen.has(event._id) || seen.has(occurrence)) return false;
      seen.add(event._id);
      seen.add(occurrence);
      return true;
    });
  const label = summary(filters) || 'Upcoming Bengaluru tech events';
  const offset = page * PAGE;
  const cards = results.slice(offset, offset + PAGE);
  if (!cards.length) {
    const reply = results.length ? 'You’ve seen all the matches.' :
      'No matches in the current listings. Try another date, topic or neighbourhood.';
    const suggestions = [filters.dates && 'Any date', filters.area && 'All areas', filters.free !== undefined && 'Any price',
      filters.format && 'Any format', 'Start over'].filter((s): s is string => !!s);
    return { reply: label + '\n' + reply, events: [], suggestions };
  }
  const more = offset + PAGE < results.length;
  const suggestions = [more && 'Show more', filters.free === undefined && 'Free only',
    !filters.dates && 'This weekend', !filters.format && 'In person', 'Start over'].filter((s): s is string => !!s);
  const count = results.length === 1 ? '1 match' : results.length + ' matches';
  const pageText = results.length > PAGE ? 'Showing ' + (offset + 1) + '–' + (offset + cards.length) + ' of ' : '';
  return { reply: label + '\n' + pageText + count + '.', events: cards, suggestions };
}
