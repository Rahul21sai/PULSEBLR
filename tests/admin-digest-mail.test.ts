import { NextResponse } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendDigestTest } from '@/lib/notifications/email';
import { formatDigestEmail } from '@/lib/notifications/digest-schedule';
import { POST } from '@/app/api/notifications/send-digest/route';

const mocks = vi.hoisted(() => ({
  gate: vi.fn(), generate: vi.fn(), send: vi.fn(), close: vi.fn(),
}));
vi.mock('@/lib/api-auth', () => ({ requireAdmin: mocks.gate, requireUser: vi.fn() }));
vi.mock('@/lib/notifications/digest', () => ({
  generateDailyDigest: mocks.generate, formatDigestAsText: () => 'admin preview', formatDigestAsHTML: () => '<p>admin preview</p>',
}));
vi.mock('pulseblr-smtp', () => ({
  createTransport: () => ({ sendMail: mocks.send, close: mocks.close }),
}));

const address = 'owner@example.test';
const empty = { newEvents: [], upcomingDeadlines: [], trackerUpdates: [], followUpReminders: [], unhealthySources: [] };

beforeEach(() => {
  vi.stubEnv('EMAIL_FROM', 'fixture@gmail.com');
  vi.stubEnv('GMAIL_APP_PASSWORD', 'aaaa bbbb cccc dddd');
  vi.stubEnv('RESEND_API_KEY', '');
  mocks.gate.mockResolvedValue({ userId: 'owner', email: address });
  mocks.generate.mockResolvedValue({ ...empty, unhealthySources: ['example'] });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe('isolated test delivery', () => {
  const message = formatDigestEmail({
    test: true, frequency: 'weekly', appUrl: 'https://example.test',
    events: [{ id: 'one', title: 'Cloud meetup', startDateTime: '2027-02-01T10:00:00Z' }],
  });
  it('only addresses the configured inbox, without a subscriber token or tracker lookup', async () => {
    vi.stubEnv('DIGEST_TEST_EMAIL', address);
    mocks.send.mockResolvedValue({ accepted: [address], rejected: [], messageId: 'sample' });
    expect((await sendDigestTest(message)).ok).toBe(true);
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send.mock.calls[0][0]).toMatchObject({
      to: { address }, subject: expect.stringContaining('[Delivery test]'), headers: undefined,
    });
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(message.html).toContain('https://example.test/events"');
    expect(message.text).toContain('one-time delivery test');
    expect(message.html + message.text).not.toMatch(/unsubscribe|stop these emails|undefined/i);
  });
  it.each(['', 'first@example.org,second@example.org'])('fails closed for missing or multiple recipients', async to => {
    vi.stubEnv('DIGEST_TEST_EMAIL', to);
    expect((await sendDigestTest(message)).ok).toBe(false);
    expect(mocks.send).not.toHaveBeenCalled();
  });
});

describe('admin digest delivery', () => {
  it('leaves an unauthorized request at the gate', async () => {
    mocks.gate.mockResolvedValue({ response: NextResponse.json({}, { status: 403 }) });
    expect((await POST()).status).toBe(403);
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('sends a requested private preview to just that admin', async () => {
    mocks.send.mockResolvedValue({ accepted: [address], rejected: [], messageId: 'local' });
    expect(await (await POST()).json()).toMatchObject({ sent: true, to: address });
    expect(mocks.generate).toHaveBeenCalledWith('owner');
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({
      to: { name: '', address }, headers: undefined, text: 'admin preview',
    }));
    expect(mocks.close).toHaveBeenCalledOnce();
  });

  it('reports empty content without claiming delivery', async () => {
    mocks.generate.mockResolvedValue(empty);
    expect(await (await POST()).json()).toMatchObject({ sent: false });
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('rejects missing credentials before generating a report', async () => {
    vi.stubEnv('GMAIL_APP_PASSWORD', '');
    expect((await POST()).status).toBe(503);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('keeps provider details private on unconfirmed delivery', async () => {
    mocks.send.mockRejectedValue(new Error('private-token'));
    const response = await POST();
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain('private-token');
    expect(mocks.send).toHaveBeenCalledOnce();
    expect(mocks.close).toHaveBeenCalledOnce();
  });
});
