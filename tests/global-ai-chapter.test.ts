import { describe, expect, it } from 'vitest';
import { globalAiChapterEvents } from '../lib/scrapers/adapters/global-ai';

// The chapter publishes naive wall-clock values plus a separate timezone label.
const card = `<a href="/e/6sazmrmv" class="gai-event">
  <time datetime="2027-09-18T09:30" data-clock-end="2027-09-18T17:00"></time>
  <span class="gai-event-tz">Asia/Kolkata</span>
  <h3 class="gai-event-title">Global AI Conference - Bengaluru</h3>
  <div class="gai-event-meta"><span>Bangalore North, India</span></div>
  <div class="gai-event-tags"><span>In person</span></div>
</a>`;
const now = Date.parse('2026-11-29T00:00:00Z');
const upcoming = (html: string) => `<div id="upcomingEventsPanel">${html}</div>`;

describe('Global AI Bengaluru chapter calendar', () => {
  it('reads only upcoming local cards and preserves IST event hours', () => {
    const html = card + upcoming(card + card) + `<div id="pastEventsPanel">${card}</div>`;
    const events = globalAiChapterEvents(html, now);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      sourceUrl: 'https://globalai.community/e/6sazmrmv',
      address: 'Bangalore North, India',
      rawFormat: 'offline',
      startDateTime: new Date('2027-09-18T04:00:00Z'),
      endDateTime: new Date('2027-09-18T11:30:00Z'),
    });
    expect(globalAiChapterEvents(upcoming(card.replace('data-clock-end', 'data-unknown')), now)[0].endDateTime).toBeUndefined();
    expect(globalAiChapterEvents(card + upcoming('') + card, now)).toEqual([]);
  });

  it.each([
    ['stale occurrence', card.replaceAll('2027-09-18', '2024-09-18')],
    ['missing start', card.replace(' datetime=', ' data-unknown=')],
    ['invalid start', card.replace('2027-09-18T09:30', '2027-02-31T09:30')],
    ['unknown timezone', card.replace('Asia/Kolkata', '')],
    ['unknown location', card.replace('Bangalore North, India', '')],
    ['other city', card.replace('Bangalore North, India', 'Chennai, India')],
    ['global webinar', card.replace('In person', 'Online')],
    ['cancelled', card.replace('In person', 'Cancelled · In person')],
    ['external event link', card.replace('/e/6sazmrmv', 'https://example.org/e/6sazmrmv')],
  ])('excludes a %s', (_label, html) => {
    expect(globalAiChapterEvents(upcoming(html), now)).toEqual([]);
  });

  it('distinguishes a changed upstream page from a healthy empty calendar', () => {
    expect(() => globalAiChapterEvents('<main>Page unavailable</main>', now)).toThrow(/panel missing/);
    expect(globalAiChapterEvents(upcoming(''), now)).toEqual([]);
  });
});
