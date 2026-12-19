import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keywordTagging, tagEvents, tagEventsWithReport } from '../lib/llm/tagger';
import { extractEventsFromText } from '../lib/llm/extract-event';
import { readReviewedEvents } from '../lib/scrapers/adapters/reviewed-events';
import { normalizeEvent } from '../lib/scrapers/normalizer';
import { ingestEvents } from '../lib/scrapers/ingestion';
import Event from '../lib/models/Event';

vi.mock('../lib/mongodb', () => ({ default: async () => undefined }));

const microsoft = {
  title: 'Microsoft Frontier Tour Bengaluru',
  sourceUrl: 'https://frontiertour.microsoft.com/flow/microsoft/bengaluru27/citylanding/page/cityhome',
  description: 'Technical sessions on building AI agents.',
  venue: 'BIEC',
};

beforeEach(() => {
  vi.stubEnv('PULSEBLR_SKIP_LLM', '1');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('first-party engineering editions', () => {
  it.each([
    ['Microsoft Frontier Tour Bengaluru', 'frontiertour.microsoft.com'],
    ['Atlassian Team for Builders Bengaluru', 'events.atlassian.com'],
    ['Grace Hopper Celebration India 2027', 'ghci.anitabindia.org'],
    ['VLSID 2027', 'vlsid.org'],
    ['Data Centre & Cloud India Expo 2027', 'dccindiaexpo.com'],
    ['AI India Expo 2027', 'www.aiindiaexpo.com'],
    ['Chipcon India Expo 2027', 'chipconindiaexpo.com'],
    ['AI Builder Summit Bengaluru', 'ai-builder-summit.thegenacademy.com'],
    ['3D PrintXpo India 2027', '3dprintxpo.com'],
    ['Bangalore 2027 FIRST Technical Colloquium', 'www.first.org'],
    ['AI Developers’ Conference India 2027', 'www.aidevcon.in'],
    ['Machine Learning Developers Summit (MLDS) Bengaluru 2027', 'mlds.analyticsindiamag.com'],
    ['Data Engineering Summit 2027', 'des.analyticsindiamag.com'],
    ['GITEX AI India 2027', 'www.gitex-india.com'],
    ['AWS Summit Bengaluru', 'aws.amazon.com'],
    ['Snowflake World Tour Bangalore', 'www.snowflake.com'],
    ['IBM TechXchange Bengaluru', 'www.ibm.com'],
  ])('accepts the official %s even with sparse metadata', (title, host) => {
    const result = keywordTagging({ title, sourceUrl: 'https://' + host + '/', description: '' });
    expect(result).toMatchObject({ tier: 'flagship', isTechEvent: true });
    expect(result.categories).toContain('Conference');
  });

  it.each([
    { sourceUrl: 'https://frontiertour.microsoft.com.example.org/' },
    { sourceUrl: 'https://microsoft.com@outside.example/' },
    { sourceUrl: 'https://luma.com/other-event' },
    { sourceUrl: undefined },
    { title: 'Microsoft Frontier Tour watch party' },
    { title: 'AWS re:Invent Watch & Build', sourceUrl: 'https://aws.amazon.com/' },
    { title: 'Microsoft Frontier Tour meetup' },
    { description: 'Join our watch party at the hotel.' },
    { description: 'This evening is by invitation only.' },
    { description: 'An employees-only programme.' },
    { description: 'The organizer is collecting visitor interest.' },
    { description: 'Registration is closed.' },
    { rawFormat: 'online' },
    { soldOut: true },
    { title: 'Bengaluru property expo', description: 'Sponsored by Microsoft and AWS.' },
    { title: 'Bengaluru HR Summit', description: 'An annual conference on hiring.' },
    { title: 'Networking dinner', venue: 'JW Marriott Grand Ballroom', attendeeCount: 4 },
  ])('rejects %j even with supporting scale signals', change => {
    const input = { ...microsoft, attendeeCount: 500, hints: ['Conference'], ...change };
    expect(keywordTagging(input).tier).not.toBe('flagship');
  });

  it('distinguishes practitioner events, technical topics and promotional classes', () => {
    expect(keywordTagging({
      title: 'NI Intelligent Engineering – Smarter Testing',
      sourceUrl: 'https://www.vvdntools.com/events/intelligent-engineering-for-smarter-testing',
      description: 'Hands-on sessions with FPGA-based controllers.',
    })).toMatchObject({ tier: 'community', isTechEvent: true });
    expect(keywordTagging({
      title: 'Inflight Continuum 1.0', description: 'How distributed workflows recover.',
    })).toMatchObject({ isTechEvent: true, categories: ['Cloud/DevOps'] });
    expect(keywordTagging({ ...microsoft, description: 'Free demo class' }).tier).toBe('advert');
  });

  it('vetoes only the cancelled Bengaluru GIDS edition, including the stale organizer date', () => {
    const gids = { title: 'Great International Developer Summit (GIDS)', city: 'Bengaluru',
      description: 'Developers discuss cloud computing and AI.' };
    for (const startDateTime of [new Date('2027-04-26T10:00Z'), new Date('2027-04-27T00:00Z')]) {
      const result = keywordTagging({ ...gids, startDateTime });
      expect(result.tier).not.toBe('flagship');
      expect(result.isTechEvent).toBe(false);
    }
    expect(keywordTagging({ ...gids, startDateTime: new Date('2028-04-27T00:00Z') }))
      .toMatchObject({ tier: 'flagship', isTechEvent: true });
    expect(keywordTagging({ ...gids, city: 'Pune', startDateTime: new Date('2027-04-27T00:00Z') }))
      .toMatchObject({ tier: 'flagship', isTechEvent: true });
  });

  it('repairs an old keyword verdict and company attribution once, preserving editorial placement', async () => {
    const row = { id: 'ms-frontier-bengaluru', publicEventUrl: microsoft.sourceUrl, city: 'Bengaluru',
      title: microsoft.title, organizer: 'Microsoft', date: '2027-02-15', venue: microsoft.venue,
      description: microsoft.description };
    const corrected = await normalizeEvent(readReviewedEvents([row], new Date(0)).events[0]);
    const spotlightAt = new Date('2026-12-01T00:00Z');
    const stored = Event.hydrate({ ...corrected, title: 'Earlier title', organizer: 'Earlier publisher',
      isTechEvent: false, tier: 'community', companies: [], category: ['Meetup'], spotlightAt });
    vi.spyOn(Event, 'findOne').mockResolvedValue(stored);
    vi.spyOn(stored, 'save').mockResolvedValue(stored);
    expect(await ingestEvents([corrected])).toMatchObject({ updated: 1, inserted: 0 });
    expect(stored).toMatchObject({ tier: 'flagship', isTechEvent: true, companies: ['Microsoft'],
      category: corrected.category, connectionScore: corrected.connectionScore, spotlightAt });

    const replay = Event.hydrate(stored.toObject());
    vi.mocked(Event.findOne).mockResolvedValue(replay);
    vi.spyOn(replay, 'save').mockResolvedValue(replay);
    expect(await ingestEvents([corrected])).toMatchObject({ updated: 0, duplicates: 1 });
    replay.tier = 'advert';
    await ingestEvents([corrected]);
    expect(replay.tier).toBe('advert');
  });
});

describe('model and fallback agreement', () => {
  beforeEach(() => {
    vi.stubEnv('PULSEBLR_SKIP_LLM', '0');
    vi.stubEnv('CLAUDE_GATEWAY_API_KEY', 'mock-credential');
    vi.stubEnv('CLAUDE_GATEWAY_BASE_URL', 'https://example.invalid');
    vi.stubEnv('CLAUDE_GATEWAY_MODEL', 'mock');
    vi.stubEnv('NVIDIA_API_KEY', '');
    vi.stubEnv('ANTHROPIC_API_KEY', '');
  });

  it('keeps verified evidence, advert precedence and vetoes despite a conflicting model', async () => {
    const content = JSON.stringify([
      { event: 1, tier: 'community', categories: ['Community/Social'], isTechEvent: false },
      { event: 2, tier: 'flagship', categories: ['Conference'], isTechEvent: true },
      { event: 3, tier: 'flagship', categories: ['Conference'], isTechEvent: true },
      { event: 4, tier: 'advert' },
    ]);
    const call = vi.fn<typeof fetch>(async () =>
      Response.json({ choices: [{ message: { content } }] }));
    vi.stubGlobal('fetch', call);
    const [real, watch, advert, modelAdvert] = await tagEvents([
      microsoft, { ...microsoft, title: microsoft.title + ' watch party' },
      { ...microsoft, description: 'Free demo class' }, microsoft,
    ]);
    expect(real).toMatchObject({ tier: 'flagship', isTechEvent: true, categories: ['AI/ML', 'Conference'] });
    expect(watch.tier).not.toBe('flagship');
    expect(advert.tier).toBe('advert');
    expect(modelAdvert.tier).toBe('advert');
    expect(String(call.mock.calls[0][1]?.body)).not.toContain(microsoft.sourceUrl);
  });

  it('counts a Claude gateway result even when its confidence equals the old fallback heuristic', async () => {
    const content = JSON.stringify([{ event: 1, categories: ['Conference'], confidence: 0.7 }]);
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ choices: [{ message: { content } }] })));
    expect((await tagEventsWithReport([microsoft])).llmTagged).toBe(1);
  });

  it('does not log authentication bodies or return them from extraction', async () => {
    const rejection = 'refused secret echo';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(rejection, { status: 401 })));
    const extraction = await extractEventsFromText({ url: microsoft.sourceUrl, text: microsoft.title });
    expect(extraction.error).toContain('401');
    expect(JSON.stringify(extraction)).not.toContain(rejection);
    const { results: [fallback], llmTagged } = await tagEventsWithReport([microsoft]);
    expect(llmTagged).toBe(0);
    expect(fallback).toMatchObject({ tier: 'flagship', isTechEvent: true });
    const warnings = JSON.stringify(vi.mocked(console.warn).mock.calls);
    expect(warnings).toContain('401');
    expect(warnings).not.toContain(rejection);
  });
});
