import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import connectDB from '@/lib/mongodb';
import User from '@/lib/models/User';
import { sendEventReminders } from '@/lib/notifications/reminders';

vi.mock('@/lib/mongodb', () => ({ default: vi.fn() }));
vi.mock('@/lib/models/User', () => ({ default: { find: vi.fn() } }));

beforeEach(() => {
  vi.stubEnv('NEXTAUTH_URL', 'https://pulse.example.org');
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe('subscriber reminder sender preflight', () => {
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
