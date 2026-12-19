import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import connectDB from '@/lib/mongodb';
import Source from '@/lib/models/Source';
import { updateSource } from '@/lib/scrapers/ingestion';
import { runPipeline, shouldPrune, type PipelineOptions } from '@/lib/scrapers/pipeline';
import { scrapeReport } from '../scripts/scrape-report';

vi.mock('@/lib/mongodb', () => ({ default: vi.fn() }));

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-14T19:00:00Z'));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('scraper audit and cleanup boundaries', () => {
  it('runs reviewed rows through the pipeline with no database or provider calls', async () => {
    vi.stubEnv('PULSEBLR_SKIP_LLM', '0');
    vi.stubEnv('CLAUDE_GATEWAY_API_KEY', 'fixture-key');
    vi.stubEnv('CLAUDE_GATEWAY_BASE_URL', 'https://example.invalid');
    vi.stubEnv('CLAUDE_GATEWAY_MODEL', 'test');
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const options = { dryRun: true, onlySources: ['reviewed-events'], prune: true };
    const result = await runPipeline(options);
    expect(result.totalNormalized).toBeGreaterThan(0);
    expect(result.tagging.keywords).toBe(result.totalNormalized);
    expect(result.ingestion.total).toBe(0);
    expect(result.pruneAttempted).toBe(false);
    expect(result.sources.map(s => s.sourceId)).toEqual(['reviewed-events']);
    expect(process.env.PULSEBLR_SKIP_LLM).toBe('0');
    expect(fetch).not.toHaveBeenCalled();
    expect(connectDB).not.toHaveBeenCalled();
    expect(scrapeReport(result, options).failures).toEqual([]);
  });

  it('stops before fetching if a write run cannot read the disabled sources', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    vi.mocked(connectDB).mockRejectedValueOnce(new Error('private database detail'));
    await expect(runPipeline({ onlySources: ['meetup-city'] })).rejects.toThrow(
      /^Could not read source controls\. No sources were fetched\.$/
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reports failed health writes without exposing database errors', async () => {
    const result = await runPipeline({ dryRun: true, onlySources: ['reviewed-events'] });
    vi.spyOn(Source, 'findOneAndUpdate').mockRejectedValueOnce(new Error('private database detail'));
    const saved = await updateSource('Test', 'ical', 'https://example.org/ical', { eventCount: 1 });
    expect(saved).toBe(false);
    result.sourceStorageErrors = 1;
    result.dryRun = false;
    const report = scrapeReport(result, { onlySources: ['reviewed-events'] });
    expect(report.failures).toEqual(['Failed source database operations — 1.']);
    expect(report.markdown).not.toContain('private database detail');
  });

  it('allows pruning only after a complete nonempty ingest without errors', () => {
    expect(shouldPrune({}, 1, 0)).toBe(true);
    const partial: PipelineOptions[] = [
      { prune: false }, { dryRun: true }, { onlySources: ['communities'] },
      { includeCompanyPages: false }, { includeEventbrite: false },
      { flagshipFocus: { company: 'IBM' } }, { flagshipFocus: { venue: 'BIEC' } },
    ];
    for (const options of partial) expect(shouldPrune(options, 1, 0)).toBe(false);
    expect(shouldPrune({}, 1, 1)).toBe(false);
    expect(shouldPrune({}, 0, 0)).toBe(false);
  });

  it('records group and calendar health against their discovery keys', async () => {
    const save = vi.spyOn(Source, 'findOneAndUpdate').mockResolvedValue(null);
    await updateSource('Renamed', 'ical', 'https://www.meetup.com/test-group/');
    await updateSource('Calendar', 'api', 'https://luma.com/calendar/cal-ABC');
    await updateSource('Meetup city', 'scrape', 'https://www.meetup.com/find/');
    expect(save.mock.calls.map(([filter]) => filter)).toEqual([
      { kind: 'meetup-group', handle: 'test-group' },
      { kind: 'luma-calendar', handle: 'cal-ABC' },
      { name: 'Meetup city', url: 'https://www.meetup.com/find/' },
    ]);
  });

  it('never counts a failed request as an empty calendar', async () => {
    const save = vi.spyOn(Source, 'findOneAndUpdate').mockResolvedValue(null);
    const url = 'https://www.meetup.com/test-group/';
    await updateSource('A', 'ical', url, { eventCount: 0, fetchFailed: true, error: 'HTTP 503' });
    const failed = save.mock.calls[0][1];
    expect(failed).toMatchObject({ lastError: 'HTTP 503' });
    expect(failed).not.toHaveProperty('$inc');
    expect(failed).not.toHaveProperty('consecutiveEmptyScrapes');
    expect(failed).not.toHaveProperty('lastEventCount');
    expect(failed).not.toHaveProperty('lastScrapedAt');
    expect(failed).toHaveProperty('lastErrorAt');
    await updateSource('A', 'ical', url, { eventCount: 0 });
    expect(save.mock.calls[1][1]).toMatchObject({
      $inc: { consecutiveEmptyScrapes: 1 }, $unset: { lastError: 1, lastErrorAt: 1 }, lastEventCount: 0,
    });
  });

  it('keeps verification and audit steps separate from all database credentials', () => {
    type Step = { name: string; if?: string; run?: string; env?: Record<string, string> };
    const workflow = load(readFileSync('.github/workflows/daily-scrape.yml', 'utf8')) as {
      jobs: { scrape: { steps: Step[] } };
    };
    const steps = workflow.jobs.scrape.steps;
    const audit = steps.find(s => s.name === 'Audit public sources')!;
    const verify = steps.find(s => s.run?.includes('test-claude.ts'))!;
    expect(audit.run).toContain('args=(--dry-run)');
    expect(Object.keys(audit.env!)).not.toContain('CLAUDE_GATEWAY_API_KEY');
    expect(verify.run).toContain('--batch');
    expect(Object.keys(verify.env!).sort()).toEqual(['CLAUDE_GATEWAY_API_KEY', 'CLAUDE_GATEWAY_BASE_URL', 'CLAUDE_GATEWAY_MODEL']);
    const run = steps.find(step => step.name === 'Run scrapers')!;
    for (const field of ['API_KEY', 'BASE_URL', 'MODEL']) {
      const value = verify.env!['CLAUDE_GATEWAY_' + field];
      expect(value).toContain("secrets[format('{0}_" + field + "', vars.CLAUDE_GATEWAY_PREFIX || 'CLAUDE_GATEWAY')]");
      expect(run.env!['CLAUDE_GATEWAY_' + field]).toBe(value);
    }
    const db = steps.filter(s => s.env?.MONGODB_URI);
    expect(db.map(s => s.name)).toEqual([
      'Verify MONGODB_URI secret is set', 'Run scrapers', 'Refresh public ticket availability and conference dates',
    ]);
    const refresh = db[2];
    expect(refresh.run).toContain('reconcile-event-quality.ts --apply');
    expect(Object.keys(refresh.env!)).toEqual(['MONGODB_URI']);
    expect(refresh.if).toContain("github.event_name != 'push'");
    expect(refresh.if).toContain('!inputs.communities_only && !inputs.company && !inputs.venue');
    for (const step of db) expect(step.if).toContain('!inputs.verify_claude && !inputs.dry_run');
  });
});

describe('Actions summary', () => {
  it('reports provider failure and partial web coverage without printing untrusted details', async () => {
    const result = await runPipeline({ dryRun: true, onlySources: ['reviewed-events'] });
    result.dryRun = false;
    expect(scrapeReport(result, {}).failures[0]).toContain('No live listings');
    result.liveRows = 1;
    result.publishedReviewIds = ['1234567890abcdef12345678', 'private diagnostic detail'];
    const review = scrapeReport(result, {});
    expect(review.markdown).toContain('/admin?tab=events&eventId=1234567890abcdef12345678');
    expect(review.markdown).not.toContain('private diagnostic detail');
    result.publishedReviewIds = [];
    result.errors.push('ignored raw detail');
    expect(scrapeReport(result, {}).warnings[0]).toContain('pipeline warnings');
    result.tagging.providers = { 'Claude gateway': 0 };
    result.tagging.errors = { 'Claude gateway': 'HTTP 400 (model or endpoint)' };
    result.sources[0].firstError = 'HTTP 503 followed by non-public text';
    result.sources[0].errors = 1;
    result.sources[0].review = ['Test — https://example.org/public', 'https://example.org/register?token=private'];
    result.flagship = {
      provider: 'gdelt', attempted: 1, failed: 1, planned: 17, retries: 1, searchErrors: ['query 1: HTTP 503'],
      news: { planned: 4, completed: 4, leads: 2 }, alternateCalendars: ['Datadog'],
      calendars: 55, failedCalendars: 13, editions: 18, failedEditions: 0, review: [], unavailable: [],
    };
    const { markdown, warnings, failures } = scrapeReport(result, {});
    expect(failures).toEqual([]);
    expect(warnings.join(' ')).toContain('classified zero');
    expect(markdown).toContain('0/17 searches completed');
    expect(markdown).toContain('16 unattempted');
    expect(markdown).toContain('42/55 calendars');
    expect(markdown).toContain('4/4 feeds read · 2 additional leads');
    expect(markdown).toContain('Alternate organizer calendars — Datadog');
    expect(warnings.join(' ')).not.toContain('No public web searches completed');
    expect(markdown).toContain('HTTP 400 (model or endpoint)');
    expect(markdown).toContain('https://example.org/public');
    expect(markdown).not.toMatch(/non-public text|token=|private/);
    result.ingestion.errors = 1;
    expect(scrapeReport(result, {}).failures).toHaveLength(1);
    result.ingestion.errors = 0;
    result.totalNormalized = 0;
    expect(scrapeReport(result, {}).failures).toHaveLength(1);
  });
});
