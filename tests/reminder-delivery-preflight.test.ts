import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import connectDB from '@/lib/mongodb';
import Event from '@/lib/models/Event';
import TrackerEntry from '@/lib/models/TrackerEntry';
import User from '@/lib/models/User';
import { sendPushReminders } from '@/lib/notifications/push';
import { sendEventReminders } from '@/lib/notifications/reminders';

vi.mock('@/lib/mongodb', () => ({ default: vi.fn() }));
vi.mock('@/lib/models/User', () => ({ default: { find: vi.fn(), findOne: vi.fn() } }));
vi.mock('@/lib/models/Event', () => ({ default: { find: vi.fn() } }));
vi.mock('@/lib/models/TrackerEntry', () => ({ default: { find: vi.fn() } }));
vi.mock('@/lib/models/PushSubscription', () => ({ default: { distinct: async () => ['member'] } }));

beforeEach(() => {
  vi.stubEnv('NEXTAUTH_URL', 'https://pulse.example.org');
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe('subscriber reminder sender preflight', () => {
  it.each(['email', 'push'])('excludes deleted events without dropping saved aliases from %s reminders', async channel => {
    const member = {
      googleId: 'member',
      email: 'member@example.org',
      preferences: { remindersEnabled: true, onboardedAt: '2026-12-01' },
    };
    const query = (rows: unknown) => ({ select: () => ({ lean: async () => rows }) }) as never;
    vi.mocked(User.find).mockReturnValue(query([member]));
    vi.mocked(User.findOne).mockReturnValue(query(member));
    vi.mocked(TrackerEntry.find).mockReturnValue(query([{ eventId: 'saved' }]));
    vi.mocked(Event.find).mockReturnValue(query([]));
    const send = channel === 'email' ? sendEventReminders : sendPushReminders;
    await send({ dryRun: true });
    expect(Event.find).toHaveBeenCalledWith({ _id: { $in: ['saved'] }, deletedAt: null });
  });

  it.each([undefined, 'http://localhost:3000', 'https://example.org/path'])(
    'refuses a live Gmail run with unusable unsubscribe origin %j', async origin => {
      vi.stubEnv('EMAIL_FROM', 'example@gmail.com');
      vi.stubEnv('GMAIL_APP_PASSWORD', 'aaaa bbbb cccc dddd');
      vi.stubEnv('NEXTAUTH_SECRET', 'fixture');
      vi.stubEnv('NEXTAUTH_URL', origin);
      expect((await sendEventReminders()).notConfigured).toEqual(['NEXTAUTH_URL']);
      expect(connectDB).not.toHaveBeenCalled();
    }
  );

  it('requires a Gmail app password even when Resend is present', async () => {
    vi.stubEnv('EMAIL_FROM', 'example@gmail.com');
    vi.stubEnv('GMAIL_APP_PASSWORD', '');
    vi.stubEnv('RESEND_API_KEY', 'fixture');
    vi.stubEnv('NEXTAUTH_SECRET', 'fixture');
    expect((await sendEventReminders()).notConfigured).toEqual(['GMAIL_APP_PASSWORD']);
    expect(connectDB).not.toHaveBeenCalled();
  });

  it('can check Gmail reminder consent without a Resend key', async () => {
    vi.stubEnv('EMAIL_FROM', 'example@gmail.com');
    vi.stubEnv('GMAIL_APP_PASSWORD', 'aaaa bbbb cccc dddd');
    vi.stubEnv('RESEND_API_KEY', '');
    vi.stubEnv('NEXTAUTH_SECRET', 'fixture');
    vi.mocked(User.find).mockReturnValue({
      select: () => ({ lean: async () => [{ googleId: 'unasked', preferences: {} }] }),
    } as never);
    const result = await sendEventReminders();
    expect(result).toMatchObject({ notConfigured: [], neverAsked: 1, emailsSent: 0 });
  });

  it.each([undefined, ' ', 'onboarding@resend.dev', 'PulseBLR <SENDER@RESEND.DEV> '])(
    'skips subscriber mail before reading data when the sender is %j', async from => {
      vi.stubEnv('EMAIL_FROM', from);
      vi.stubEnv('RESEND_API_KEY', 'fixture');
      vi.stubEnv('NEXTAUTH_SECRET', 'fixture');
      const result = await sendEventReminders();
      expect(result).toMatchObject({ notConfigured: ['EMAIL_FROM'], emailsSent: 0, perUser: [] });
      expect(connectDB).not.toHaveBeenCalled();
    }
  );
});
