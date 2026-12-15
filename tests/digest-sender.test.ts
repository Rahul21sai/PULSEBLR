import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkMailSender } from '@/lib/notifications/check-sender';

const testFrom = 'PulseBLR <notify@Mail.Example.com>';
const key = 'private-fixture';
const verified = { id: 'one', name: 'mail.example.com', status: 'verified', capabilities: { sending: 'enabled' } };
const page = (data: object[], more = false) => Response.json({ data, has_more: more });

afterEach(() => vi.unstubAllGlobals());

describe('subscriber sender diagnostics', () => {
  it('reports both a blank secret and incomplete DNS without exposing identities', async () => {
    const request = vi.fn().mockResolvedValue(page([{ ...verified, status: 'not_started' }]));
    vi.stubGlobal('fetch', request);
    const { errors } = await checkMailSender('', key);
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain('EMAIL_FROM');
    expect(errors[1]).toContain('DKIM');
    expect(errors.join(' ')).not.toMatch(/example\.com|private-fixture/);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toMatch(/^https:\/\/api\.resend\.com\/domains\?/);
    expect(request.mock.calls[0][1].method).toBe('GET');
  });

  it('does not contact Resend without credentials', async () => {
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    expect((await checkMailSender(testFrom, ' ')).errors[0]).toContain('RESEND_API_KEY');
    expect(request).not.toHaveBeenCalled();
  });

  it('checks the exact domain on subsequent pages even when another sender is verified', async () => {
    const request = vi.fn().mockResolvedValueOnce(page([{ ...verified, name: 'example.com' }], true))
      .mockResolvedValueOnce(page([verified]));
    vi.stubGlobal('fetch', request);
    expect(await checkMailSender(testFrom, key)).toEqual({ errors: [], warnings: [] });
    expect(request.mock.calls[1][0]).toContain('after=one');
  });

  it.each([
    [{ ...verified, status: 'pending' }, 'DKIM'],
    [{ ...verified, capabilities: { sending: 'disabled' } }, 'disabled'],
    [{ ...verified, name: 'example.com' }, 'missing'],
  ] as const)('refuses a mismatched or unverified domain', async (domain, problem) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(page([domain])));
    expect((await checkMailSender(testFrom, key)).errors[0]).toContain(problem);
  });

  it('warns about a sending-only key without exposing a raw error or requiring elevated permissions', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      name: 'restricted_api_key', message: 'private-fixture',
    }, { status: 403 })));
    const result = await checkMailSender(testFrom, key);
    expect(result.errors).toEqual([]);
    expect(result.warnings[0]).toContain('sending-only');
    expect(JSON.stringify(result)).not.toContain(key);
  });

  it('reports rejected credentials without echoing the provider response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      name: 'invalid_api_key', message: 'private-fixture',
    }, { status: 401 })));
    const result = await checkMailSender(testFrom, key);
    expect(result.errors[0]).toContain('RESEND_API_KEY');
    expect(JSON.stringify(result)).not.toContain(key);
  });

  it('isolates the sender check from the database, subscription signing key and delivery step', () => {
    const workflow = load(readFileSync('.github/workflows/daily-digest.yml', 'utf8')) as {
      jobs: { 'send-digest': { steps: { name: string; if?: string; env?: Record<string, string>; run?: string }[] } };
    };
    const steps = workflow.jobs['send-digest'].steps;
    const check = steps.find(step => step.name === 'Verify subscriber sender');
    expect(check?.if).toBe('inputs.verify_sender');
    expect(Object.keys(check?.env ?? {}).sort()).toEqual(['EMAIL_FROM', 'GMAIL_APP_PASSWORD', 'RESEND_API_KEY']);
    expect(check?.env?.GMAIL_APP_PASSWORD).toBe('${{ secrets.GMAIL_APP_PASSWORD }}');
    expect(steps.find(step => step.name === 'Send the digest')?.env?.GMAIL_APP_PASSWORD)
      .toBe('${{ secrets.GMAIL_APP_PASSWORD }}');
    expect(check?.env?.EMAIL_FROM).toBe('${{ secrets.GMAIL_USER || secrets.EMAIL_FROM }}');
    expect(steps.find(step => step.name === 'Send the digest')?.env?.EMAIL_FROM).toBe(check?.env?.EMAIL_FROM);
    expect(check?.run).toBe('node --import=tsx scripts/check-mail-sender.ts');
    expect(steps.find(step => step.name === 'Send the digest')?.if).toBe('${{ !inputs.verify_sender }}');
  });

  it('uses the same sender and Gmail secret for scheduled reminder mail', () => {
    const workflow = load(readFileSync('.github/workflows/daily-reminders.yml', 'utf8')) as {
      jobs: { 'send-reminders': { steps: { name: string; env?: Record<string, string> }[] } };
    };
    const send = workflow.jobs['send-reminders'].steps.find(step => step.name === 'Send event reminders');
    expect(send?.env).toMatchObject({
      GMAIL_APP_PASSWORD: '${{ secrets.GMAIL_APP_PASSWORD }}',
      EMAIL_FROM: '${{ secrets.GMAIL_USER || secrets.EMAIL_FROM }}',
      RESEND_API_KEY: '${{ secrets.RESEND_API_KEY }}',
    });
  });
});
