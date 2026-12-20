import { NextRequest } from 'next/server';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as companies } from '@/app/api/companies/route';
import { POST as chat } from '@/app/api/events/chat/route';
import CompaniesLayout from '@/app/companies/layout';
import DigestPage from '@/app/digest/page';
import EventDirectory from '@/app/events/page';
import { buildEventFilter } from '@/lib/events/query';
import { availableRegistrationFilter } from '@/lib/events/registration';
import { resetRateLimits } from '@/lib/security/rate-limit';

const { auth, connect, find, week, card, rows } = vi.hoisted(() => ({
  auth: vi.fn(), connect: vi.fn(), find: vi.fn(), week: vi.fn(), card: vi.fn(), rows: vi.fn(),
}));

vi.mock('@/auth', () => ({ auth }));
vi.mock('@/lib/mongodb', () => ({ default: connect }));
vi.mock('@/lib/models/Event', async original => ({
  ...await original<typeof import('@/lib/models/Event')>(), default: { find },
}));
vi.mock('@/lib/notifications/digest', () => ({ getPublicDigestWeek: week }));
vi.mock('next/navigation', () => ({ redirect: (target: string) => { throw Error(target); } }));
vi.mock('@/app/components/AppShell', () => ({ default: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/app/components/PublicNav', () => ({ MemberLink: () => null }));
vi.mock('@/app/components/GuestEventPreview', () => ({ GuestEventPicks: () => 'Preview only' }));
vi.mock('@/app/components/GuestDirectoryView', () => ({ default: () => null }));
vi.mock('@/app/components/EventGridCard', () => ({ default: card }));
vi.mock('@/app/topics/ViewerEventRows', () => ({ default: rows }));

const now = new Date('2027-02-05T06:00:00Z');
const member = { user: { id: 'member' } };
const event = {
  _id: 'one', title: 'AI workshop', startDateTime: new Date('2027-02-06T06:00:00Z'),
  organizer: 'Tech Guild', isFree: true, venue: 'City Hall', applyLink: 'private-registration',
  sourceUrl: 'private-source', onlineLink: 'private-room', description: 'registration in description',
};
function ask(messages: unknown, options: Record<string, unknown> = {}) {
  return chat(new Request('https://example.test/api/events/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages, ...options }),
  }));
}
function setupGatewaySearch(userId: string) {
  auth.mockResolvedValue({ user: { id: userId } });
  find.mockReturnValue({
    select: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
    maxTimeMS: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue([event]),
  });
  vi.stubEnv('CLAUDE_GATEWAY_PREFIX', 'CHAT_TEST');
  vi.stubEnv('CHAT_TEST_API_KEY', 'private-fixture');
  vi.stubEnv('CHAT_TEST_BASE_URL', 'https://gateway.example/v1');
  vi.stubEnv('CHAT_TEST_MODEL', 'claude-sonnet-5');
  const gateway = vi.fn();
  vi.stubGlobal('fetch', gateway);
  return gateway;
}
beforeEach(() => {
  vi.resetAllMocks();
  resetRateLimits();
  auth.mockResolvedValue(null);
  vi.useFakeTimers();
  vi.setSystemTime(now);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('guest previews and member discovery', () => {
  it('returns the fixed preview and sends deeper pages and searches to their sign-in destination before any query', async () => {
    const page = await EventDirectory({ searchParams: Promise.resolve({}) });
    expect(renderToStaticMarkup(page)).toContain('Preview only');
    for (const params of [{ page: '2' }, { q: 'cloud' }]) {
      const target = '/events?' + new URLSearchParams(Object.entries(params));
      await expect(EventDirectory({ searchParams: Promise.resolve(params) }))
        .rejects.toThrow('/login?callbackUrl=' + encodeURIComponent(target));
    }
    expect(connect).not.toHaveBeenCalled();
  });

  it('protects the companies page, directory API and chat before any data read', async () => {
    await expect(CompaniesLayout({ children: 'directory' })).rejects.toThrow('/login?callbackUrl=%2Fcompanies');
    expect((await companies(new NextRequest('https://example.test/api/companies'))).status).toBe(401);
    expect((await ask([])).status).toBe(401);
    expect(connect).not.toHaveBeenCalled();
    auth.mockResolvedValue(member);
    expect(await CompaniesLayout({ children: 'directory' })).toBe('directory');
  });

  it('caps the digest even when the loader returns extra rows, and strips links from guest client props', async () => {
    const events = Array.from({ length: 12 }, (_, i) => ({ ...event, _id: String(i) }));
    week.mockResolvedValue({ events, total: 17, free: 12, inPerson: 10, from: now, to: new Date('2027-02-12') });
    const html = renderToStaticMarkup(await DigestPage());
    expect(week).toHaveBeenCalledWith({ limit: 6 });
    expect(html).toContain('/login?callbackUrl=%2Fdigest');
    expect(card).toHaveBeenCalledTimes(6);
    expect(rows).not.toHaveBeenCalled();
    for (const [props] of card.mock.calls) {
      expect(props.preview).toBe(true);
      expect(props.event).toMatchObject({ title: event.title });
      for (const key of ['applyLink', 'sourceUrl', 'onlineLink', 'description']) expect(props.event).not.toHaveProperty(key);
    }
    auth.mockResolvedValue(member);
    renderToStaticMarkup(await DigestPage());
    expect(week).toHaveBeenLastCalledWith({ limit: 12 });
    expect(rows.mock.calls[0][0].events).toHaveLength(12);
  });

  it('rejects malformed or excessive chat history before a database query', async () => {
    auth.mockResolvedValue(member);
    for (const messages of [null, [], [' '], [false], ['x'.repeat(241)], Array(11).fill('AI')]) {
      expect((await ask(messages)).status).toBe(400);
    }
    expect(connect).not.toHaveBeenCalled();
  });

  it('searches shared events and returns just the matching card facts', async () => {
    auth.mockResolvedValue(member);
    const query = {
      select: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
      maxTimeMS: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue([event, { ...event, _id: 'two', isFree: false }]),
    };
    find.mockReturnValue(query);
    const result = await ask(['AI workshops', 'Only free']);
    expect(result.status).toBe(200);
    expect(result.headers.get('Cache-Control')).toBe('private, no-store');
    expect(find).toHaveBeenCalledWith({ $and: [
      buildEventFilter({ techOnly: true, includeOngoing: true, spanning: true }, null, now), availableRegistrationFilter(now),
    ] });
    expect(query.select.mock.calls[0][0]).not.toMatch(/applyLink|sourceUrl|onlineLink/);
    expect((await result.json()).events).toEqual([{
      _id: event._id, title: event.title, venue: event.venue, startDateTime: event.startDateTime.toISOString(), dateOnlyStart: false,
    }]);
  });

  it('only forwards a new opted-in question and never lets Claude supply event links or listings', async () => {
    vi.stubEnv('CLAUDE_GATEWAY_PREFIX', 'CHAT_TEST');
    vi.stubEnv('CHAT_TEST_API_KEY', 'fixture');
    vi.stubEnv('CHAT_TEST_BASE_URL', 'https://gateway.example/v1/');
    vi.stubEnv('CHAT_TEST_MODEL', 'test-model');
    const gateway = vi.fn().mockResolvedValueOnce(Response.json({
      choices: [{ message: { content: '{"topic":"AI/ML","kind":"Workshop"}' } }],
    })).mockResolvedValueOnce(Response.json({
      choices: [{ message: { content: '{"topic":"AI/ML","events":[{"_id":"invented"}]}' } }],
    })).mockRejectedValueOnce(new Error('provider detail'));
    vi.stubGlobal('fetch', gateway);
    const input = 'Where can I get hands-on practice with machine learning?';
    expect((await ask([input], { ai: true })).status).toBe(401);
    auth.mockResolvedValue(member);
    expect((await ask([input], { ai: 'yes' })).status).toBe(400);
    expect((await ask([input], { ai: true, allowFallback: 'no' })).status).toBe(400);
    expect((await ask(['AI', input], { ai: true, intents: [{ $where: 'abc' }] })).status).toBe(400);
    expect(connect).not.toHaveBeenCalled();
    find.mockReturnValue({
      select: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
      maxTimeMS: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue([event, { ...event, _id: 'two', title: 'Rust meetup' }]),
    });
    expect((await (await ask([input])).json()).mode).toBe('local');
    expect((await (await ask(['myemail@example.org'], { ai: true })).json()).mode).toBe('local');
    expect(gateway).not.toHaveBeenCalled();
    const first = await (await ask(['Free events', input], { ai: true })).json();
    expect(first.mode).toBe('claude');
    expect(first.events).toEqual([expect.objectContaining({ _id: event._id })]);
    expect(gateway).toHaveBeenCalledOnce();
    const [url, options] = gateway.mock.calls[0];
    expect(url).toBe('https://gateway.example/v1/chat/completions');
    expect(options).toMatchObject({ redirect: 'error', cache: 'no-store' });
    expect(JSON.parse(options.body)).toMatchObject({
      model: 'test-model', temperature: 1,
      messages: [{ role: 'system' }, { role: 'user', content: input }],
    });
    expect(options.body).not.toMatch(/Free events|member|City Hall|private-registration|Tech Guild|Rust meetup/);
    const follow = await (await ask([input, 'Free only'], { ai: true, intents: [first.intent] })).json();
    expect(follow.events).toEqual(first.events);
    expect(gateway).toHaveBeenCalledOnce();
    for (const reason of ['untrusted result', 'gateway failure']) {
      const response = await (await ask(['AI workshops'], { ai: true })).json();
      expect(response.mode, reason).toBe('fallback');
      expect(response.events).toEqual(first.events);
      expect(JSON.stringify(response)).not.toMatch(/invented|provider detail/);
    }
  });

  it('sends one bearer scheme and one completion path for dashboard-formatted settings', async () => {
    const gateway = setupGatewaySearch('dashboard-settings').mockResolvedValueOnce(Response.json({
      choices: [{ message: { content: '{"topic":"AI/ML"}' } }],
    }));
    vi.stubEnv('CHAT_TEST_API_KEY', ' "Bearer fixture"\\n');
    vi.stubEnv('CHAT_TEST_BASE_URL', "'https://gateway.example/v1/chat-models/chat/completions/'");
    vi.stubEnv('CHAT_TEST_MODEL', '"claude-sonnet-5-5"');
    expect((await (await ask(['Find AI events'], { ai: true })).json()).mode).toBe('claude');
    expect(gateway).toHaveBeenCalledOnce();
    const [url, options] = gateway.mock.calls[0];
    expect(url).toBe('https://gateway.example/v1/chat-models/chat/completions');
    expect(options.headers.Authorization).toBe('Bearer fixture');
    expect(JSON.parse(options.body).model).toBe('claude-sonnet-5-5');
  });

  it('rejects malformed credentials and endpoints before sending a question', async () => {
    const gateway = setupGatewaySearch('invalid-settings');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      for (const [key, url] of [
        ['Bearer Bearer private-fixture', 'https://gateway.example/v1'],
        ['private-fixture', 'https://gateway.example/v1?key=private-fixture'],
        ['private-fixture', 'https://private-fixture@gateway.example/v1'],
      ]) {
        vi.stubEnv('CHAT_TEST_API_KEY', key);
        vi.stubEnv('CHAT_TEST_BASE_URL', url);
        expect((await (await ask(['Find AI events'], { ai: true })).json()).mode).toBe('fallback');
      }
      expect(gateway).not.toHaveBeenCalled();
      expect(warn.mock.calls).toEqual(Array(3).fill(['[Ask Pulse] Standard search fallback (configuration)']));
    } finally {
      warn.mockRestore();
    }
  });

  it('distinguishes a wrapped throttle on the legacy endpoint without logging its host', async () => {
    const gateway = setupGatewaySearch('wrapped-limit')
      .mockResolvedValueOnce(new Response('Too many requests', { status: 400 }));
    vi.stubEnv('CHAT_TEST_BASE_URL', 'https://private-beta.example/v1');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect((await (await ask(['Find AI events'], { ai: true })).json()).mode).toBe('fallback');
      expect(gateway).toHaveBeenCalledOnce();
      expect(warn.mock.calls).toEqual([
        ['[Ask Pulse] Standard search fallback (limit) stage=completion http=400 endpoint=legacy-beta'],
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  describe('Ask Pulse gateway recovery', () => {
    const question = 'Find AI workshops';
    const strict = async () => ask([question], { ai: true, allowFallback: false });
    const answer = () => Response.json({
      model: 'claude-sonnet-5', choices: [{ message: { content: '{"topic":"AI/ML"}' } }],
    });
    const rejected = (detail: string, wait = '0') => new Response(detail, {
      status: 400, headers: { 'Retry-After': wait },
    });

    it('recovers an unexplained 400 on a proven model with the identical completion and deadline', async () => {
      const gateway = setupGatewaySearch('warm-recovery').mockResolvedValueOnce(answer())
        .mockResolvedValueOnce(rejected('private provider detail')).mockResolvedValueOnce(answer());
      const info = vi.spyOn(console, 'info').mockImplementation(() => {});
      try {
        const first = await (await strict()).json();
        expect(first.mode).toBe('claude');
        const recovered = await (await ask(['Free events', question], {
          ai: true, allowFallback: false, intents: [{ free: true }],
        })).json();
        expect(recovered.mode).toBe('claude');
        expect(recovered.events).toEqual([expect.objectContaining({ _id: 'one' })]);
        expect(gateway).toHaveBeenCalledTimes(3);
        const [, [url, original], [retryUrl, retry]] = gateway.mock.calls;
        expect(retryUrl).toEqual(url);
        expect(retry.body).toBe(original.body);
        expect(retry.body).not.toContain('Free events');
        expect(retry.signal).toBe(original.signal);
        expect(info.mock.calls.slice(-2)).toEqual([
          ['[Ask Pulse] Retrying completion http=400 hint=unclassified'],
          ['[Ask Pulse] Filters validated source=cached configured=true reported=match retry=400'],
        ]);
      } finally {
        info.mockRestore();
      }
    });

    it('retries a temporarily unavailable model directly without switching versions', async () => {
      const gateway = setupGatewaySearch('temporary-error')
        .mockResolvedValueOnce(rejected('Model temporarily unavailable')).mockResolvedValueOnce(answer());
      vi.stubEnv('CHAT_TEST_API_KEY', 'fixture-temporary');
      expect((await (await strict()).json()).mode).toBe('claude');
      expect(gateway).toHaveBeenCalledTimes(2);
      expect(gateway.mock.calls[1][0]).toBe(gateway.mock.calls[0][0]);
    });

    it('stops at one retry and lets a member explicitly choose a local search', async () => {
      const gateway = setupGatewaySearch('persistent-error')
        .mockImplementation(async () => rejected('Upstream temporarily overloaded'));
      vi.stubEnv('CHAT_TEST_API_KEY', 'fixture-cold');
      const result = await strict();
      expect(result.headers.get('Cache-Control')).toBe('private, no-store');
      expect(await result.json()).toEqual({ mode: 'unavailable' });
      expect(gateway).toHaveBeenCalledTimes(2);
      const local = await (await ask([question], { ai: false })).json();
      expect(local.mode).toBe('local');
      expect(local.events).toHaveLength(1);
      expect(gateway).toHaveBeenCalledTimes(2);
    });

    it.each([
      ['Temperature validation failed', '0'], ['blocked by policy', '0'], ['Too many requests', '0'],
      ['Invalid API key', '0'], ['Context length exceeded', '0'], ['Upstream timed out', '0'],
      ['Service unavailable', '60'],
    ])('never repeats known rejections or sleeps past the budget for %s', async (detail, wait) => {
      const gateway = setupGatewaySearch('known-failure').mockResolvedValueOnce(answer())
        .mockResolvedValueOnce(rejected(detail, wait));
      await strict();
      expect(await (await strict()).json()).toEqual({ mode: 'unavailable' });
      expect(gateway).toHaveBeenCalledTimes(2);
    });

    it('does not spend a retry on an unexplained cold failure or a late response', async () => {
      const gateway = setupGatewaySearch('cold-error').mockResolvedValueOnce(rejected('Bad request'))
        .mockImplementationOnce(async () => {
          vi.advanceTimersByTime(16_000);
          return rejected('Service unavailable');
        });
      vi.stubEnv('CHAT_TEST_API_KEY', 'fixture-new-config');
      for (let i = 1; i <= 2; i++) {
        expect(await (await strict()).json()).toEqual({ mode: 'unavailable' });
        expect(gateway).toHaveBeenCalledTimes(i);
      }
    });

    it('charges recovery attempts against the same six completion budget', async () => {
      const gateway = setupGatewaySearch('retry-budget')
        .mockImplementation(async () => rejected('Temporary outage'));
      for (let i = 0; i < 4; i++) expect(await (await strict()).json()).toEqual({ mode: 'unavailable' });
      expect(gateway).toHaveBeenCalledTimes(6);
    });
  });

  it('uses another stable version only when both the request and the catalogue confirm removal', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const gateway = setupGatewaySearch('catalogue-reader')
        .mockResolvedValueOnce(new Response('Model not found', { status: 400 }))
        .mockResolvedValueOnce(Response.json({ data: [{ id: 'claude-opus-7' }, { id: 'claude-sonnet-5-5' }] }))
        .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: '{"topic":"AI/ML"}' } }] }))
        .mockResolvedValueOnce(new Response('Private provider error', { status: 401 }))
        .mockResolvedValueOnce(new Response('rate limit', { status: 429 }));
      vi.stubEnv('CHAT_TEST_API_KEY', 'catalogue-reader-fixture');
      const search = async () => (await ask(['Find AI events'], { ai: true })).json();
      expect((await search()).mode).toBe('claude');
      expect(gateway.mock.calls[1][0]).toBe('https://gateway.example/v1/models');
      expect(JSON.parse(gateway.mock.calls[2][1].body)).toMatchObject({ model: 'claude-sonnet-5-5', temperature: 1 });
      expect((await search()).mode).toBe('fallback');
      expect((await search()).mode).toBe('fallback');
      expect(gateway).toHaveBeenCalledTimes(5);
      expect(warn.mock.calls).toEqual([
        ['[Ask Pulse] Standard search fallback (access) stage=completion http=401'],
        ['[Ask Pulse] Standard search fallback (limit) stage=completion http=429'],
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  describe('Ask Pulse model selection', () => {
    const missing = () => new Response('Model not found', { status: 404 });
    const catalogue = (id: string) => Response.json({ data: [{ id }] });
    const answer = (content = '{"topic":"AI/ML"}', model?: string) =>
      Response.json({ model, choices: [{ message: { content } }] });
    const search = async () => (await (await ask(['Find AI events'], { ai: true })).json()).mode;
    function replacement(name: string, result = answer()) {
      const gateway = setupGatewaySearch(name);
      vi.stubEnv('CHAT_TEST_API_KEY', 'fixture-' + name);
      return gateway.mockResolvedValueOnce(missing()).mockResolvedValueOnce(catalogue('claude-sonnet-5-5'))
        .mockResolvedValueOnce(result).mockImplementation(async () => answer());
    }

    it('shares one 20 second deadline and reuses a validated replacement for one hour', async () => {
      const gateway = replacement('expiry');
      const timeout = vi.spyOn(AbortSignal, 'timeout');
      try {
        expect(await search()).toBe('claude');
        expect(timeout).toHaveBeenCalledExactlyOnceWith(20_000);
        const signal = gateway.mock.calls[0][1].signal;
        expect(signal).toBeInstanceOf(AbortSignal);
        expect(gateway.mock.calls[1][1].signal).toBe(signal);
        expect(gateway.mock.calls[2][1].signal).toBe(signal);
      } finally {
        timeout.mockRestore();
      }
      vi.advanceTimersByTime(59 * 60_000);
      expect(await search()).toBe('claude');
      expect(JSON.parse(gateway.mock.calls[3][1].body).model).toBe('claude-sonnet-5-5');
      vi.advanceTimersByTime(60_001);
      expect(await search()).toBe('claude');
      expect(JSON.parse(gateway.mock.calls[4][1].body).model).toBe('claude-sonnet-5');
      expect(gateway).toHaveBeenCalledTimes(5);
    });

    it.each([
      ['API_KEY', 'another-fixture'],
      ['BASE_URL', 'https://other.example/v1'],
      ['MODEL', 'claude-sonnet-6'],
    ])('isolates a successful selection when %s changes', async (field, value) => {
      const gateway = replacement('isolation-' + field);
      expect(await search()).toBe('claude');
      vi.stubEnv('CHAT_TEST_' + field, value);
      expect(await search()).toBe('claude');
      expect(JSON.parse(gateway.mock.calls[3][1].body).model).toBe(field === 'MODEL' ? value : 'claude-sonnet-5');
      expect(gateway).toHaveBeenCalledTimes(4);
    });

    it('does not remember a replacement that returned invalid filters', async () => {
      const gateway = replacement('invalid', answer('{"events":["invented"]}'));
      expect(await search()).toBe('fallback');
      expect(await search()).toBe('claude');
      expect(JSON.parse(gateway.mock.calls[3][1].body).model).toBe('claude-sonnet-5');
    });

    it('reports only fixed success diagnostics, including whether the provider confirmed the selected model', async () => {
      const gateway = replacement('diagnostics', answer(undefined, 'claude-sonnet-5-5'));
      gateway.mockResolvedValueOnce(answer(undefined, 'private-provider-model'));
      const info = vi.spyOn(console, 'info').mockImplementation(() => {});
      try {
        expect(await search()).toBe('claude');
        expect(await search()).toBe('claude');
        vi.stubEnv('CHAT_TEST_MODEL', 'claude-sonnet-5-5');
        expect(await search()).toBe('claude');
        expect(info.mock.calls).toEqual([
          ['[Ask Pulse] Filters validated source=replacement configured=false reported=match'],
          ['[Ask Pulse] Filters validated source=cached configured=false reported=different'],
          ['[Ask Pulse] Filters validated source=configured configured=true reported=absent'],
        ]);
      } finally {
        info.mockRestore();
      }
    });

    it('refreshes a missing cached model and uses its validated successor directly', async () => {
      const gateway = replacement('stale');
      expect(await search()).toBe('claude');
      gateway.mockResolvedValueOnce(missing()).mockResolvedValueOnce(catalogue('claude-sonnet-6'));
      expect(await search()).toBe('claude');
      expect(JSON.parse(gateway.mock.calls[3][1].body).model).toBe('claude-sonnet-5-5');
      expect(gateway.mock.calls[4][0]).toBe('https://gateway.example/v1/models');
      expect(await search()).toBe('claude');
      expect(JSON.parse(gateway.mock.calls[6][1].body).model).toBe('claude-sonnet-6');
      expect(gateway).toHaveBeenCalledTimes(7);
    });
  });

  it.each([
    { status: 403, detail: 'Access denied', suffix: '' },
    { status: 403, detail: 'Access denied by policy', suffix: ' hint=policy-denied' },
    { status: 401, detail: 'Developer API key has expired', suffix: ' hint=key-expired' },
    { status: 401, detail: 'Unrecognized gateway key', suffix: ' hint=key-unrecognized' },
    { status: 400, detail: 'Invalid API key', suffix: ' hint=key-invalid' },
  ])('keeps $status $detail diagnostics server-only and never retries denied access', async ({ status, detail, suffix }) => {
    const question = 'Find AI workshops';
    const gateway = setupGatewaySearch('private-account-' + detail).mockResolvedValueOnce(Response.json({
      detail: detail + '\nprivate-fixture ' + question + ' ##[error] private-detail',
    }, { status, headers: { 'x-request-id': 'private-id' } }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const response = await ask([question], { ai: true });
      const body = await response.json();
      expect(response.status).toBe(200);
      expect(body).toMatchObject({ mode: 'fallback', intent: null, events: [{ _id: event._id }] });
      expect(JSON.stringify(body)).not.toMatch(/private-|gateway\.example|claude-sonnet|stage=|http=|hint=/);
      expect(JSON.stringify(body)).not.toContain(detail);
      expect(gateway).toHaveBeenCalledOnce();
      expect(warn.mock.calls).toEqual([
        ['[Ask Pulse] Standard search fallback (access) stage=completion http=' + status + suffix],
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  it.each([
    { stage: 'catalogue', status: 403, calls: 2 },
    { stage: 'replacement', status: 401, calls: 3 },
  ])('identifies a denied $stage call without retrying it', async ({ stage, status, calls }) => {
    const gateway = setupGatewaySearch('denied-' + stage)
      .mockResolvedValueOnce(new Response('Model not found', { status: 404 }));
    if (stage === 'replacement') {
      gateway.mockResolvedValueOnce(Response.json({ data: [{ id: 'claude-sonnet-5-5' }] }));
    }
    gateway.mockResolvedValueOnce(new Response('Access denied', { status }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const body = await (await ask(['Find AI events'], { ai: true })).json();
      expect(body.mode).toBe('fallback');
      expect(gateway).toHaveBeenCalledTimes(calls);
      expect(warn.mock.calls).toEqual([
        ['[Ask Pulse] Standard search fallback (access) stage=' + stage + ' http=' + status],
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  it('limits model calls while keeping standard search available, then slows excessive requests', async () => {
    auth.mockResolvedValue({ user: { id: 'budget-check' } });
    vi.stubEnv('CLAUDE_GATEWAY_PREFIX', 'CHAT_TEST');
    vi.stubEnv('CHAT_TEST_API_KEY', 'fixture');
    vi.stubEnv('CHAT_TEST_BASE_URL', 'https://gateway.example/v1/');
    vi.stubEnv('CHAT_TEST_MODEL', 'test-model');
    const gateway = vi.fn().mockRejectedValue(new Error('timeout'));
    vi.stubGlobal('fetch', gateway);
    find.mockReturnValue({
      select: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
      maxTimeMS: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue([event]),
    });
    for (let i = 0; i < 24; i++) {
      const result = await ask(['AI workshops'], { ai: true });
      expect((await result.json()).events).toHaveLength(1);
    }
    expect(gateway).toHaveBeenCalledTimes(6);
    const throttled = await ask(['AI workshops'], { ai: true });
    expect(throttled.status).toBe(429);
    expect(Number(throttled.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(find).toHaveBeenCalledTimes(24);
  });
});
