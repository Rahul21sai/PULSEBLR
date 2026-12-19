import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const event = { title: 'Bangalore Kubernetes Meetup', description: 'Cloud and observability' };
const inputs = (count: number) => Array.from({ length: count }, () => event);
const answer = (event: number) => ({ event, categories: ['Conference'], confidence: 0.6 });
const completion = (data: unknown) =>
  Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] });

beforeEach(() => {
  // Each case starts a fresh process's worth of circuit breaker state.
  vi.resetModules();
  vi.stubEnv('PULSEBLR_SKIP_LLM', '0');
  vi.stubEnv('CLAUDE_GATEWAY_API_KEY', '  private-key  ');
  vi.stubEnv('CLAUDE_GATEWAY_BASE_URL', 'https://gateway.example.invalid/v1/chat-models/');
  vi.stubEnv('CLAUDE_GATEWAY_MODEL', '  private-model  ');
  vi.stubEnv('NVIDIA_API_KEY', '');
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('scraper tagging provider coverage', () => {
  it('uses a complete deployment prefix without mixing credentials or dropping a previous model', async () => {
    const { tagEventsWithReport } = await import('../lib/llm/tagger');
    vi.stubEnv('CLAUDE_GATEWAY_PREFIX', 'HOSTED');
    vi.stubEnv('HOSTED_BASE_URL', 'https://hosted.example.invalid/api');
    vi.stubEnv('HOSTED_API_KEY', 'hosted-test');
    vi.stubEnv('HOSTED_MODEL', '');
    const send = vi.fn<typeof fetch>(async () => completion(answer(1)));
    vi.stubGlobal('fetch', send);
    expect((await tagEventsWithReport([event])).summary.keywords).toBe(1);
    expect(send).not.toHaveBeenCalled();

    for (const model of ['claude-sonnet-5-5', 'claude-sonnet-5']) {
      vi.stubEnv('HOSTED_MODEL', model);
      expect((await tagEventsWithReport([event])).summary.providers['Claude gateway']).toBe(1);
      const [url, options] = send.mock.calls.at(-1)!;
      expect(url).toBe('https://hosted.example.invalid/api/chat/completions');
      expect(options?.headers).toMatchObject({ Authorization: 'Bearer hosted-test' });
      expect(JSON.parse(String(options?.body)).model).toBe(model);
    }
  });

  it('vetoes off-topic listings even when the model marks them as tech', async () => {
    const { tagEventsWithReport } = await import('../lib/llm/tagger');
    const batch = [
      { title: 'Bingo night', description: 'Meet new people.' },
      { title: 'Free DevOps demo class', description: 'New batch starts next week.' },
      event,
    ];
    vi.stubGlobal('fetch', vi.fn(async () => completion(
      batch.map((_, i) => ({ ...answer(i + 1), isTechEvent: true, confidence: 1 })),
    )));
    const { results, summary } = await tagEventsWithReport(batch);
    expect(summary.llm).toBe(batch.length);
    expect(results.map(result => result.isTechEvent)).toEqual([false, false, true]);
  });

  it('respects a per-run keyword-only choice and sends the supported Claude gateway request on the next call', async () => {
    const { tagEventsWithReport } = await import('../lib/llm/tagger');
    const send = vi.fn<typeof fetch>(async () => completion(answer(1)));
    vi.stubGlobal('fetch', send);
    expect((await tagEventsWithReport([event], { skipLlm: true })).summary).toEqual({
      total: 1, llm: 0, keywords: 1, providers: {}, disabled: [], errors: {},
    });
    expect(send).not.toHaveBeenCalled();
    const report = await tagEventsWithReport([event]);
    expect(send).toHaveBeenCalledTimes(1);
    const [url, options] = send.mock.calls[0];
    expect(url).toBe('https://gateway.example.invalid/v1/chat-models/chat/completions');
    expect(options).toMatchObject({ redirect: 'error', headers: { Authorization: 'Bearer private-key' } });
    expect(JSON.parse(String(options?.body))).toMatchObject({ temperature: 1, model: 'private-model' });
    expect(report.summary).toEqual({
      total: 1, llm: 1, keywords: 0, providers: { 'Claude gateway': 1 }, errors: {}, disabled: [],
    });
  });

  it('honours Retry-After on the first wrapped 400 and caps the total attempts at four', async () => {
    const { tagEventsWithReport } = await import('../lib/llm/tagger');
    vi.useFakeTimers();
    const send = vi.fn<typeof fetch>(async () =>
      new Response('litellm.RateLimitError', { status: 400, headers: { 'Retry-After': '2' } }));
    vi.stubGlobal('fetch', send);
    const pending = tagEventsWithReport([event]);
    await vi.advanceTimersByTimeAsync(1999);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4001);
    const { summary } = await pending;
    expect(send).toHaveBeenCalledTimes(4);
    expect(summary).toMatchObject({ keywords: 1, errors: { 'Claude gateway': 'HTTP 400 (rate limited)' } });
  });

  it.each([
    ['Model not found', 'model or endpoint'],
    ['Access denied', 'credentials or access'],
    ['Unknown gatewayKey', 'credentials or access'],
    ['Bad input', 'request rejected'],
  ])('safely classifies %s without reflecting gateway input into logs or reports', async (error, reason) => {
    const { tagEventsWithReport } = await import('../lib/llm/tagger');
    const send = vi.fn<typeof fetch>(async () => new Response(error + ' private-echo', { status: 400 }));
    vi.stubGlobal('fetch', send);
    const { summary } = await tagEventsWithReport(inputs(60));
    expect(send).toHaveBeenCalledTimes(3);
    expect(summary).toMatchObject({
      llm: 0, keywords: 60, disabled: ['Claude gateway'], errors: { 'Claude gateway': `HTTP 400 (${reason})` },
    });
    expect(JSON.stringify([summary, vi.mocked(console.warn).mock.calls, vi.mocked(console.log).mock.calls]))
      .not.toContain('private-');
  });

  it('never logs raw transport or malformed JSON errors', async () => {
    const { tagEventsWithReport } = await import('../lib/llm/tagger');
    vi.stubGlobal('fetch', vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new Error('private-transport'))
      .mockResolvedValueOnce(new Response('private-gateway')));
    const first = await tagEventsWithReport([event]);
    const second = await tagEventsWithReport([event]);
    expect(first.summary.errors['Claude gateway']).toBe('provider request failed');
    expect(second.summary.errors['Claude gateway']).toBe('invalid JSON response');
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain('private-');
  });

  it('counts unique usable classifications by event number and preserves skipped rows', async () => {
    const { keywordTagging, tagEventsWithReport } = await import('../lib/llm/tagger');
    vi.stubGlobal('fetch', vi.fn(async () => completion([
      answer(4), answer(4), { event: 2, confidence: 1 }, { ...answer(1), event: '1-bad' }, answer(3),
    ])));
    const { results, llmTagged, summary } = await tagEventsWithReport(inputs(5));
    expect(llmTagged).toBe(2);
    expect(summary).toMatchObject({ llm: 2, keywords: 3, providers: { 'Claude gateway': 2 } });
    expect(results[0]).toEqual(keywordTagging(event));
    expect(results[1]).toEqual(keywordTagging(event));
    expect(results[2].categories).toEqual(['Conference']);
    expect(results[3].categories).toEqual(['Conference']);
    expect(results[4]).toEqual(keywordTagging(event));
  });

  it('does not credit empty, unnumbered or out-of-bounds answers as successful tagging', async () => {
    const { tagEventsWithReport } = await import('../lib/llm/tagger');
    vi.stubGlobal('fetch', vi.fn(async () => completion([{}, { categories: ['Conference'] }, answer(4)])));
    expect((await tagEventsWithReport(inputs(3))).summary).toMatchObject({
      llm: 0, keywords: 3, errors: { 'Claude gateway': 'invalid classification response' },
    });
  });

  it('re-batches for NVIDIA on the first Claude gateway rejection and attributes coverage to the actual provider', async () => {
    const { tagEventsWithReport } = await import('../lib/llm/tagger');
    vi.stubEnv('NVIDIA_API_KEY', 'other-key');
    vi.stubEnv('NVIDIA_BASE_URL', 'https://nvidia.example.invalid/v1');
    const sizes: number[] = [];
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (url, options) => {
      const prompt: string = JSON.parse(String(options?.body)).messages[1].content;
      const size = prompt.split('\n\n').length;
      sizes.push(size);
      if (String(url).startsWith('https://gateway.')) return new Response(null, { status: 401 });
      return completion(Array.from({ length: size }, (_, i) => answer(i + 1)));
    }));
    const { summary } = await tagEventsWithReport(inputs(16));
    expect(sizes).toEqual([15, 5, 5, 5, 1]);
    expect(summary).toEqual({
      total: 16, llm: 16, keywords: 0, providers: { 'Claude gateway': 0, 'NVIDIA NIM': 16 },
      disabled: ['Claude gateway'], errors: { 'Claude gateway': 'HTTP 401 (credentials or access)' },
    });
  });
});

describe('retired Claude gateway models', () => {
  beforeEach(() => vi.stubEnv('CLAUDE_GATEWAY_MODEL', 'claude-sonnet-5'));
  const missing = () => new Response('Model not found', { status: 400 });
  const catalogue = (...ids: string[]) => Response.json({ data: ids.map(id => ({ id })) });

  it.each([400, 404])('pins a single same-tier version after %i and confirmed absence', async status => {
    const { tagEventsWithReport } = await import('../lib/llm/tagger');
    const send = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('Model not found', { status }))
      .mockResolvedValueOnce(catalogue('claude-opus-5', 'claude-sonnet-4-5', 'claude-sonnet-4-6',
        'claude-sonnet-6-preview', 'claude-haiku-5', 'untrusted/claude-sonnet-7'))
      .mockImplementation(async () => completion([answer(1)]));
    vi.stubGlobal('fetch', send);
    for (let i = 0; i < 2; ++i) {
      const { summary } = await tagEventsWithReport([event]);
      expect(summary).toMatchObject({ gatewayFallback: true, providers: { 'Claude gateway': 1 }, keywords: 0 });
      expect(JSON.stringify(summary)).not.toContain('claude-');
    }
    expect(send).toHaveBeenCalledTimes(4);
    const base = 'https://gateway.example.invalid/v1/chat-models';
    expect(send.mock.calls[1]).toEqual([base + '/models', expect.objectContaining({
      headers: { Authorization: 'Bearer private-key' }, redirect: 'error',
    })]);
    for (const [url, init] of send.mock.calls.slice(2)) {
      expect(url).toBe(base + '/chat/completions');
      expect(JSON.parse(String(init?.body))).toMatchObject({ model: 'claude-sonnet-4-6', temperature: 1 });
    }
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain('claude-');
  });

  it.each([
    ['listed', () => catalogue('claude-sonnet-5', 'claude-sonnet-4')],
    ['different tier', () => catalogue('claude-opus-5', 'claude-haiku-4', 'claude-sonnet-5-preview')],
    ['incomplete', () => Response.json({ has_more: true, data: [{ id: 'claude-sonnet-4' }] })],
    ['invalid', () => Response.json({ data: [null, { id: 'claude-sonnet-4' }] })],
    ['unavailable', () => new Response(null, { status: 503 })],
  ] as const)('keeps keyword fallback with a %s catalogue', async (_, response) => {
    const { tagEventsWithReport } = await import('../lib/llm/tagger');
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(missing()).mockResolvedValueOnce(response());
    vi.stubGlobal('fetch', send);
    const { summary } = await tagEventsWithReport([event]);
    expect(summary.gatewayFallback).toBeUndefined();
    expect(summary.keywords).toBe(1);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('does not hunt for further models if the replacement also fails', async () => {
    const { tagEventsWithReport } = await import('../lib/llm/tagger');
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(missing())
      .mockResolvedValueOnce(catalogue('claude-sonnet-4-6', 'claude-sonnet-4-5'))
      .mockResolvedValueOnce(missing());
    vi.stubGlobal('fetch', send);
    const { summary } = await tagEventsWithReport([event]);
    expect(summary.gatewayFallback).toBeUndefined();
    expect(summary.keywords).toBe(1);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it.each([['Access denied', 400], ['Bad request', 400], ['Model not found', 403], ['Service down', 503]] as const)(
    'does not query a catalogue after %s', async (body, status) => {
      const { tagEventsWithReport } = await import('../lib/llm/tagger');
      const send = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(body, { status }));
      vi.stubGlobal('fetch', send);
      expect((await tagEventsWithReport([event])).summary.llm).toBe(0);
      expect(send).toHaveBeenCalledTimes(1);
    }
  );
});
