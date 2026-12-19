import { afterEach, describe, expect, it, vi } from 'vitest';
import connectDB from '@/lib/mongodb';
import { LUMA_COMPANIONS, planLumaCalendars } from '@/lib/scrapers/luma-companions';
import { LUMA_SEED_CALENDARS } from '@/lib/scrapers/adapters/luma';
import { COMPANY_EVENT_PAGES, scrapeCompanyPage } from '@/lib/scrapers/adapters/universal';
import type { DiscoveredSource, ScrapeResult } from '@/lib/scrapers/core/types';
import { runPipeline } from '@/lib/scrapers/pipeline';
import { scrapeReport } from '../scripts/scrape-report';

vi.mock('@/lib/mongodb', () => ({ default: vi.fn() }));
vi.mock('@/lib/scrapers/adapters/universal', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/scrapers/adapters/universal')>(),
  scrapeCompanyPage: vi.fn(),
}));

const [mongo, razorpay, nullBlr, airtribe] = LUMA_COMPANIONS;
const due: DiscoveredSource[] = LUMA_COMPANIONS.map(({ handle, label }) => ({ kind: 'luma-calendar', handle, label }));
const other = { kind: 'luma-calendar', label: 'Another host', handle: 'cal-example' };
const empty: ScrapeResult = { startedAt: new Date(), durationMs: 0, sourceId: 'fixture', label: 'Fixture',
  events: [], errors: [] };
const event = { title: 'Database meetup', description: 'Cloud database meetup', source: 'luma',
  sourceUrl: 'https://luma.com/example', startDateTime: new Date('2027-02-01') };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('companion calendars', () => {
  it('keeps due companions within the shared budget, with each handle read at most once', () => {
    for (const row of due) expect(LUMA_SEED_CALENDARS.filter(c => c.handle === row.handle)).toHaveLength(1);
    const plan = planLumaCalendars({ due: [other, ...due, ...due], skipped: [] }, 'all', () => true, COMPANY_EVENT_PAGES);
    expect(plan.due).toEqual([...due, other]);
    expect(plan.summarize(plan.due.slice(0, 3), [empty, null, { ...empty, events: [event], errors: ['page 2'] }]))
      .toEqual([
        { label: mongo.label, status: 'empty', events: 0 },
        { label: razorpay.label, status: 'failed', events: 0 },
        { label: nullBlr.label, status: 'partial', events: 1 },
        { label: airtribe.label, status: 'capped', events: 0 },
      ]);
  });

  it('never re-adds a deferred, disabled or missing persisted handle', () => {
    const disabled = new Set(['https://www.mongodb.com/events', 'https://luma.com/razorpay-rize/', 'airtribe']);
    const plan = planLumaCalendars({ due, skipped: [nullBlr] }, 'all',
      (...keys) => !keys.some(key => disabled.has(key)), COMPANY_EVENT_PAGES);
    expect(plan.due).toEqual([]);
    expect(plan.summarize([], []).map(row => row.status)).toEqual(['disabled', 'disabled', 'deferred', 'disabled']);
    const scoped = planLumaCalendars({ due: [other, due[0], due[1], due[3]], skipped: [other] }, 'companies',
      (...keys) => !keys.includes(mongo.handle) && !keys.includes('https://luma.com/calendar/' + razorpay.handle),
      COMPANY_EVENT_PAGES);
    expect(scoped.due).toEqual([]);
    expect(scoped.skipped).toEqual([]);
    expect(scoped.summarize([], []).map(row => row.status)).toEqual(['disabled', 'disabled', 'not loaded']);
  });

  it('reads just three companions on a company sweep and retains the original HTTP failure', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.mocked(scrapeCompanyPage).mockImplementation(async page => ({
      ...empty, errors: page.organizer === 'null Bangalore' ? ['HTTP 403'] : [],
    }));
    const requests: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const handle = new URL(url).searchParams.get('calendar_api_id')!;
      requests.push(handle);
      return Response.json(handle === razorpay.handle ? { unexpected: true } : { entries: [] });
    }));
    const options = { dryRun: true, onlySources: ['company-pages'] };
    const result = await runPipeline(options);
    expect(connectDB).not.toHaveBeenCalled();
    expect(requests.sort()).toEqual([mongo.handle, razorpay.handle, nullBlr.handle].sort());
    expect(result.lumaCompanions?.map(row => row.status)).toEqual(['empty', 'failed', 'empty']);
    expect(result.sources.find(row => row.sourceId === 'company-pages')?.errors).toBe(1);
    expect(result.sources.find(row => row.sourceId === 'luma-calendars')?.errors).toBe(1);
    const { markdown } = scrapeReport(result, options);
    expect(markdown).toContain('Null Bangalore Events — empty');
    expect(markdown).toContain('HTTP 403');
    expect(markdown).not.toContain('Airtribe');
  });
});
