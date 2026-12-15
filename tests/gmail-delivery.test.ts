import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkMailSender } from '@/lib/notifications/check-sender';
import { sendDigestEmail, sendReminderEmail } from '@/lib/notifications/email';

const smtp = vi.hoisted(() => ({
  createTransport: vi.fn(), sendMail: vi.fn(), verify: vi.fn(), close: vi.fn(),
}));
vi.mock('pulseblr-smtp', () => ({ createTransport: smtp.createTransport }));

const from = 'PulseBLR <example@Gmail.com>';
const pass = 'aaaa bbbb cccc dddd';
const message = {
  to: 'reader@example.org', subject: 'Bengaluru events', html: '<p>Test</p>', text: 'Test',
  unsubscribeUrl: 'https://example.org/api/digest/unsubscribe?u=fixture', idempotencyKey: 'digest/fixture',
};
const request = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', request);
  vi.stubEnv('EMAIL_FROM', from);
  vi.stubEnv('GMAIL_APP_PASSWORD', pass);
  vi.stubEnv('RESEND_API_KEY', 'fixture');
  smtp.createTransport.mockReturnValue(smtp);
  smtp.sendMail.mockResolvedValue({ accepted: [message.to], rejected: [], messageId: 'receipt' });
  smtp.verify.mockResolvedValue(true);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Gmail SMTP sender', () => {
  it('uses fixed TLS and authenticates only in the sender check', async () => {
    expect(await checkMailSender(from, 'fixture', pass)).toEqual({ errors: [], warnings: [] });
    expect(smtp.createTransport).toHaveBeenCalledWith(expect.objectContaining({
      host: 'smtp.gmail.com', port: 465, secure: true, forceAuth: true,
      tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
      auth: { user: 'example@Gmail.com', pass: 'aaaabbbbccccdddd' },
      disableFileAccess: true, disableUrlAccess: true,
    }));
    expect(smtp.verify).toHaveBeenCalledTimes(1);
    expect(smtp.close).toHaveBeenCalledTimes(1);
    expect(smtp.sendMail).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('never verifies Gmail through Resend if its app password is unavailable or fails', async () => {
    const missing = await checkMailSender(from, 'fixture', '');
    expect(missing.errors[0]).toMatch(/GMAIL_APP_PASSWORD/);
    expect(missing.errors[0]).toContain('GMAIL_USER takes precedence over EMAIL_FROM');
    expect(smtp.createTransport).not.toHaveBeenCalled();
    smtp.verify.mockRejectedValue(new Error(from + pass));
    const denied = await checkMailSender(from, 'fixture', pass);
    expect(denied.errors[0]).toMatch(/Gmail SMTP verification failed/);
    expect(JSON.stringify(denied)).not.toMatch(/example@|aaaa/);
    expect(smtp.close).toHaveBeenCalledOnce();
    expect(request).not.toHaveBeenCalled();
  });

  it.each([
    ['EAUTH', 535, 'authentication failed'],
    ['ENOAUTH', undefined, 'authentication failed'],
    ['EAUTH', 454, 'temporary SMTP failure'],
    ['EDNS', undefined, 'DNS'],
    ['ETLS', undefined, 'TLS'],
    ['ETIMEDOUT', undefined, 'timed out'],
    ['ESOCKET', undefined, 'connection failed'],
    ['ECONNECTION', undefined, 'connection failed'],
    ['unknown-private-code', undefined, 'verification failed'],
  ] as const)('reports a safe diagnostic for %s (%s)', async (code, responseCode, diagnosis) => {
    smtp.verify.mockRejectedValue(Object.assign(new Error(from + pass), {
      code, responseCode, response: 'private provider response', command: 'private command',
    }));
    const result = await checkMailSender(from, 'fixture', pass);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain(diagnosis);
    if (diagnosis === 'authentication failed') {
      expect(result.errors[0]).toContain('GMAIL_USER takes precedence over EMAIL_FROM');
      expect(result.errors[0]).toContain('GMAIL_APP_PASSWORD');
    } else {
      expect(result.errors[0]).not.toContain('GMAIL_APP_PASSWORD');
    }
    expect(JSON.stringify(result)).not.toMatch(/example@|aaaa|private|fixture/);
    expect(smtp.close).toHaveBeenCalledOnce();
    expect(smtp.sendMail).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it.each(['digest', 'reminder'])('sends one %s with scoped unsubscribe headers', async kind => {
    const unsubscribeUrl = message.unsubscribeUrl.replace('digest', kind);
    const send = kind === 'digest' ? sendDigestEmail : sendReminderEmail;
    expect(await send({ ...message, unsubscribeUrl })).toEqual({ ok: true, id: 'receipt' });
    expect(smtp.sendMail).toHaveBeenCalledOnce();
    expect(smtp.sendMail).toHaveBeenCalledWith({
      from: { name: 'PulseBLR', address: 'example@Gmail.com' }, to: { name: '', address: message.to },
      subject: message.subject, text: message.text, html: message.html,
      headers: { 'List-Unsubscribe': '<' + unsubscribeUrl + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    });
    expect(smtp.close).toHaveBeenCalledOnce();
    expect(request).not.toHaveBeenCalled();
  });

  it('does not retry or fall back when SMTP acceptance is ambiguous', async () => {
    smtp.sendMail.mockRejectedValue(new Error('Connection lost ' + pass));
    const result = await sendDigestEmail(message);
    expect(result.ok).toBe(false);
    expect(result.error).not.toContain(pass);
    expect(smtp.sendMail).toHaveBeenCalledOnce();
    expect(smtp.close).toHaveBeenCalledOnce();
    expect(request).not.toHaveBeenCalled();
  });

  it('rejects an address list before attempting delivery', async () => {
    expect((await sendDigestEmail({ ...message, to: 'one@example.org,two@example.org' })).ok).toBe(false);
    expect(smtp.createTransport).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('keeps verified custom senders on Resend even with a Gmail password present', async () => {
    vi.stubEnv('EMAIL_FROM', 'PulseBLR <notify@example.org>');
    request.mockResolvedValue(Response.json({ id: 'resend-receipt' }));
    expect(await sendDigestEmail(message)).toEqual({ ok: true, id: 'resend-receipt' });
    expect(request).toHaveBeenCalledOnce();
    expect(smtp.createTransport).not.toHaveBeenCalled();
  });
});
