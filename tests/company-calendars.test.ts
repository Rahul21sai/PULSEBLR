import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchJson, fetchText } from '../lib/scrapers/core/http';
import { COMPANY_EVENT_PAGES, scrapeCompanyPage } from '../lib/scrapers/adapters/universal';

vi.mock('../lib/scrapers/core/http', async importOriginal => ({
  ...await importOriginal<typeof import('../lib/scrapers/core/http')>(),
  fetchText: vi.fn(), fetchJson: vi.fn(),
}));

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

function page(organizer: string, html: string) {
  vi.mocked(fetchText).mockResolvedValueOnce(html);
  return scrapeCompanyPage(COMPANY_EVENT_PAGES.find(p => p.organizer === organizer)!);
}

describe('official company calendars', () => {
  it('distinguishes an overseas tour from unreadable pages and missed local events', async () => {
    const tour = '<main>Upcoming events <a href="/events/tour">London January 20, 2030</a></main>';
    expect((await page('Docker', tour)).errors).toEqual([]);
    expect(fetchText).toHaveBeenCalledTimes(1);
    for (const html of [tour.replace('London', 'Bengaluru'), 'Events loading...', 'Access denied']) {
      expect((await page('Docker', html)).errors).toHaveLength(1);
    }
    vi.mocked(fetchText).mockRejectedValueOnce(new Error('HTTP 403'));
    expect((await scrapeCompanyPage({ organizer: 'Example', url: 'https://example.org/' })).errors[0]).toContain('403');
  });

  it('keeps the reviewed Atlassian time and URL for a repeated date-only card', async () => {
    vi.useFakeTimers().setSystemTime(new Date('2026-12-16'));
    const text = (value: string) => ({ value });
    const icon = (name: string, value: string) => ({ type: 'textWithIcon', parameters: { icon: text(name), text: text(value) } });
    const make = (city: string, path: string) => ({ type: 'blockContainer', slots: { component: [
      { type: 'contentBlock', parameters: { title: text('Team for Builders: ' + city) } },
      { type: 'blockContainer', slots: { component: [icon('CalendarIcon', '25-27 February 2027'), icon('LocationIcon', city)] } },
      { type: 'link', parameters: { text: text('Register today'), href: text('https://events.atlassian.com/' + path) } },
    ] } });
    const card = make('Bengaluru', 'teamforbuilders-bengaluru?utm_source=test');
    const payload = JSON.stringify({ cards: [card, make('Berlin', 'teamforbuilders-berlin'), card] });
    const result = await page('Atlassian', '<script>\nwindow._uniformPreloadedComposition=' + payload + '\n</script>');
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({
      sourceUrl: 'https://events.atlassian.com/teamforbuilders-bengaluru/home',
      startDateTime: new Date('2027-02-25T08:00:00+05:30'),
    });
  });

  it('reads only upcoming local project JSON and retains good projects if a second read fails', async () => {
    const card = (path: string) => '<a class="card--upcoming" href="' + path + '">' +
      '<div class="card__body"><div aria-label="15 Jan 2030, Bangalore"></div></div></a>';
    vi.mocked(fetchJson).mockResolvedValueOnce({ project: { title: 'Cloud', start_at: '2030-01-15T08:30:00Z',
      location: 'Bengaluru', absolute_url: 'https://hasgeek.com/demo/cloud/' } }).mockRejectedValueOnce(new Error('HTTP 500'));
    const result = await page('Hasgeek', card('/demo/cloud/') + card('/demo/talk/') + card('//example.org/'));
    expect(result.events.map(row => row.title)).toEqual(['Cloud']);
    expect(result.errors).toHaveLength(1);
    expect(fetchJson).toHaveBeenCalledTimes(2);
  });

  it('ignores the chapter archive and rejects a broken upcoming section', async () => {
    const start = '<div id="chapter-upcoming-events">';
    const old = start + 'No upcoming event for this chapter.</div>' + start + 'Archive</div>';
    expect(await page('null Bangalore', old)).toMatchObject({ events: [], errors: [] });
    expect((await page('null Bangalore', '<main>No upcoming event for this chapter.</main>')).errors).toHaveLength(1);
  });
});
