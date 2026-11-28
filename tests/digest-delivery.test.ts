import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import connectDB from '@/lib/mongodb';
import User from '@/lib/models/User';
import DigestLog from '@/lib/models/DigestLog';
import Event from '@/lib/models/Event';
import { isMailRecipient, sendDigestEmail } from '@/lib/notifications/email';
import { sendScheduledDigests } from '@/lib/notifications/digest';

vi.mock('@/lib/mongodb', () => ({ default: vi.fn() }));
vi.mock('@/lib/models/User', () => ({ default: { find: vi.fn() } }));
vi.mock('@/lib/models/Event', () => ({ default: { aggregate: vi.fn() } }));
vi.mock('@/lib/models/DigestLog', () => ({
  default: { init: vi.fn(), findOne: vi.fn(), countDocuments: vi.fn(), create: vi.fn(),
    findOneAndUpdate: vi.fn(), updateOne: vi.fn() },
}));
vi.mock('@/lib/notifications/email', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/notifications/email')>(),
  sendDigestEmail: vi.fn(),
}));

const now = new Date('2026-11-28T02:30:00Z');
const user = {
  googleId: 'subject-a', email: 'reader@example.com',
  preferences: { digestFrequency: 'daily', onboardedAt: now },
};
// Model-shaped query doubles let the scheduler run without a network or a mailbox.
function selected<T>(value: T) {
  return { select: () => ({ lean: async () => value }) } as never;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('RESEND_API_KEY', 'test-key');
  vi.stubEnv('NEXTAUTH_SECRET', 'test-secret');
  vi.stubEnv('NEXTAUTH_URL', 'https://pulseblr.example.com');
  vi.mocked(User.find).mockReturnValue(selected([user]));
  vi.mocked(DigestLog.findOne).mockReturnValue(selected(null));
  vi.mocked(DigestLog.countDocuments).mockResolvedValue(0);
  vi.mocked(Event.aggregate).mockResolvedValue([{
    _id: '123', title: 'Bengaluru meetup', startDateTime: now,
  }]);
  vi.mocked(sendDigestEmail).mockResolvedValue({ ok: true, id: 'receipt' });
});
afterEach(() => vi.unstubAllEnvs());

describe('scheduled digest delivery', () => {
  it('preflights the mail origin before reading the database or claiming a send', async () => {
    vi.stubEnv('NEXTAUTH_URL', 'http://localhost:3000');
    expect((await sendScheduledDigests({ now })).notConfigured).toEqual(['NEXTAUTH_URL']);
    expect(connectDB).not.toHaveBeenCalled();
  });

  it('makes a dry run without email credentials, claims or delivery', async () => {
    for (const key of ['RESEND_API_KEY', 'NEXTAUTH_SECRET', 'NEXTAUTH_URL']) vi.stubEnv(key, '');
    const report = await sendScheduledDigests({ now, dryRun: true });
    expect(report.perUser[0]?.outcome).toBe('dry-run');
    expect(DigestLog.create).not.toHaveBeenCalled();
    expect(DigestLog.init).not.toHaveBeenCalled();
    expect(sendDigestEmail).not.toHaveBeenCalled();
  });

  it('skips a subject-only placeholder before reading events', async () => {
    vi.mocked(User.find).mockReturnValue(selected([{ ...user, email: 'subject@placeholder.invalid' }]));
    expect((await sendScheduledDigests({ now })).perUser[0]?.outcome).toBe('no-email');
    expect(isMailRecipient('subject@PLACEHOLDER.INVALID')).toBe(false);
    expect(Event.aggregate).not.toHaveBeenCalled();
    expect(sendDigestEmail).not.toHaveBeenCalled();
  });

  it('refills duplicate shortlist slots, preserves later sessions, and filters closed registration', async () => {
    const a = { title: 'Bengaluru Rust Meetup', city: 'Bengaluru', venue: 'Venue A', startDateTime: now };
    vi.mocked(Event.aggregate).mockResolvedValue([
      { ...a, _id: 'one', source: 'luma' }, { ...a, _id: 'two', source: 'meetup' },
      { ...a, _id: 'three', source: 'luma', startDateTime: new Date(+now + 3600_000) },
    ]);
    const result = await sendScheduledDigests({ now, maxEvents: 2, dryRun: true });
    expect(result.perUser[0]?.events).toBe(2);
    const match = vi.mocked(Event.aggregate).mock.calls[0]?.[0]?.[0];
    expect(match).toMatchObject({ $match: { $and: expect.arrayContaining([
      { soldOut: { $ne: true } },
      { $or: [{ registrationDeadline: null }, { registrationDeadline: { $gte: now } }] },
    ]) } });
    vi.mocked(DigestLog.create).mockResolvedValue({ id: 'claim' } as never);
    await sendScheduledDigests({ now, maxEvents: 2 });
    expect(DigestLog.create).toHaveBeenCalledWith(expect.objectContaining({ eventIds: ['one', 'three'] }));
  });

  it('does not reclaim a pending delivery when retrying failures', async () => {
    vi.mocked(DigestLog.findOne).mockReturnValue(selected({ _id: 'claim', status: 'pending' }));
    await sendScheduledDigests({ now, retryFailed: true });
    expect(DigestLog.findOneAndUpdate).not.toHaveBeenCalled();
    expect(DigestLog.create).not.toHaveBeenCalled();
    expect(sendDigestEmail).not.toHaveBeenCalled();
  });

  it('reuses a failed claim and its provider idempotency key only when it wins the retry', async () => {
    vi.mocked(DigestLog.findOne).mockReturnValue(selected({ _id: 'claim', status: 'failed' }));
    vi.mocked(DigestLog.findOneAndUpdate).mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'claim' });
    expect((await sendScheduledDigests({ now, retryFailed: true })).emailsSent).toBe(0);
    expect((await sendScheduledDigests({ now, retryFailed: true })).emailsSent).toBe(1);
    expect(DigestLog.findOneAndUpdate).toHaveBeenCalledWith({ _id: 'claim', status: 'failed' }, expect.anything());
    expect(sendDigestEmail).toHaveBeenCalledTimes(1);
    expect(sendDigestEmail).toHaveBeenCalledWith(expect.objectContaining({
      to: user.email, idempotencyKey: 'digest/claim',
    }));
  });
});
