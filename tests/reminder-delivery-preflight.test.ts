import { afterEach, describe, expect, it, vi } from 'vitest';
import connectDB from '@/lib/mongodb';
import { sendEventReminders } from '@/lib/notifications/reminders';

vi.mock('@/lib/mongodb', () => ({ default: vi.fn() }));

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe('subscriber reminder sender preflight', () => {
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
