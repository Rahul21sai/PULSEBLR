import { load } from 'cheerio';
import { isValid, parseISO } from 'date-fns';
import { rawOccurrenceKey } from '../core/event-match';
import { isBengaluru } from '../core/geo';
import { fetchText } from '../core/http';
import type { RawEvent, ScrapeResult } from '../core/types';

export const GLOBAL_AI_CHAPTER = 'https://globalai.community/chapters/bengaluru/';
const ORGANIZER = 'Global AI Bengaluru';

function localTime(value: string | undefined): Date | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return;
  const date = parseISO(value + '+05:30');
  return isValid(date) ? date : undefined;
}

export function globalAiChapterEvents(html: string, now = Date.now()): RawEvent[] {
  const $ = load(html);
  // The header advertises worldwide events, and the chapter also renders a past-events panel.
  const panel = $('#upcomingEventsPanel');
  if (!panel.length) throw new Error('Global AI chapter upcoming-events panel missing');

  const events = new Map<string, RawEvent>();
  for (const card of panel.find('a.gai-event')) {
    const row = $(card);
    const href = row.attr('href') ?? '';
    if (!/^\/e\/[a-z\d-]+\/?$/i.test(href)) continue;
    const title = row.find('.gai-event-title').text().trim();
    const location = row.find('.gai-event-meta').text().trim();
    if (!title || isBengaluru({ address: location }) !== true) continue;
    if (row.find('.gai-event-tz').text().trim() !== 'Asia/Kolkata') continue;
    const tags = row.find('.gai-event-tags').text();
    if (!/\b(in person|hybrid)\b/i.test(tags) || /\b(cancelled|canceled|postponed)\b/i.test(tags)) continue;
    const clock = row.find('time[datetime]').first();
    const start = localTime(clock.attr('datetime'));
    if (!start) continue;
    const end = localTime(clock.attr('data-clock-end'));
    const endDateTime = end && end >= start ? end : undefined;
    if ((endDateTime ?? start).getTime() < now) continue;

    const sourceUrl = new URL(href, GLOBAL_AI_CHAPTER).href;
    const imagePath = row.find('.gai-event-thumb img').attr('src');
    const event: RawEvent = {
      title, description: title, sourceUrl, source: 'company', organizer: ORGANIZER,
      city: 'Bengaluru', address: location, rawFormat: /\bhybrid\b/i.test(tags) ? 'hybrid' : 'offline',
      startDateTime: start, endDateTime, timezone: 'Asia/Kolkata', isFree: null,
      imageUrl: imagePath?.startsWith('/img/event/') ? new URL(imagePath, GLOBAL_AI_CHAPTER).href : undefined,
    };
    events.set(rawOccurrenceKey(event), event);
  }
  return [...events.values()];
}

export async function scrapeGlobalAiChapter(): Promise<ScrapeResult> {
  const startedAt = new Date();
  const result: ScrapeResult = {
    sourceId: GLOBAL_AI_CHAPTER, label: ORGANIZER, events: [], errors: [], startedAt, durationMs: 0,
  };
  try {
    result.events = globalAiChapterEvents(await fetchText(GLOBAL_AI_CHAPTER, { retries: 2 }));
  } catch (error) {
    result.errors.push(error instanceof Error ? error.message : String(error));
  }
  result.durationMs = Date.now() - startedAt.getTime();
  return result;
}
