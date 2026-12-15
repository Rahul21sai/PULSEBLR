import { describe, expect, it } from 'vitest';
import { parseGuestCardInput } from '../lib/cards/guest-input';

const requestId = 'eedc8903-84a0-4b01-a2a9-a45650d493a0';
const guest = { name: 'Priya', consent: true, requestId };

describe('guest consent and contact details', () => {
  it('returns only clean contact fields and a canonical request ID', () => {
    const result = parseGuestCardInput({
      ...guest, requestId: requestId.toUpperCase(), name: ' Priya  ', email: ' PRIYA@Example.test ',
      company: ' Company ', phone: ' +91 98765 43210 ', role: '   ', linkedin: 'linkedin.com/in/Priya?fromQR=1',
    });
    expect(result).toStrictEqual({ ok: true, value: {
      requestId, name: 'Priya', email: 'priya@example.test', company: 'Company', phone: '+91 98765 43210',
      linkedin: 'https://www.linkedin.com/in/priya', linkedinSlug: 'priya',
    } });
  });

  it('keeps a LinkedIn business card code case-sensitive and separate from profile identity', () => {
    const linkedin = 'https://www.linkedin.com/qr/Ab3_oP-zy?trkCode=BusinessCard';
    expect(parseGuestCardInput({ ...guest, linkedin })).toStrictEqual({
      ok: true, value: { name: guest.name, requestId, linkedin },
    });
  });

  it.each([{ email: 'priya@example.test' }, { phone: '98765 43210' }, { linkedin: '@priya' }])(
    'accepts one usable contact channel %j', channel => {
      expect(parseGuestCardInput({ ...guest, ...channel }).ok).toBe(true);
    });

  it.each([
    null, [], 'guest', guest, { ...guest, phone: ' ', email: '', linkedin: '' }, { ...guest, company: 'Company' },
  ])('requires a name and a way to reach the guest (%j)', body => {
    expect(parseGuestCardInput(body).ok).toBe(false);
  });

  it.each([
    { name: ' ' }, { name: 1 }, { name: 'A\nB' }, { name: 'a'.repeat(121) }, { role: null }, { company: ['a'] },
    { consent: 'true' }, { consent: false }, { consent: undefined }, { requestId: null },
    { requestId: requestId.replace('-4b01-', '-1b01-') }, { requestId: ' ' + requestId },
    { phone: '123' }, { phone: '1234567890123456' }, { phone: '1234567890abc' },
    { email: 'test@invalid' }, { email: 'a@example.test\r\nb' }, { email: 'a'.repeat(200) + '@test.co' },
    { linkedin: 'https://linkedin.com/qr/' + 'A'.repeat(480) },
    { linkedin: 'https://linkedin.com/company/abc' }, { linkedin: 'https://linkedin.com.evil.test/in/u' },
    { linkedin: 'https://linkedin.com/in/a%0Ab' }, { linkedin: 'https://linkedin.com/in/..%2Fadmin' },
    { userId: 'owner' }, { linkedinSlug: 'other' }, { sourceProfileId: 'owner' }, { folderId: 'general' },
    { note: 'private' }, { constructor: 'x' }, JSON.parse('{"__proto__": {}}'),
  ])('rejects invalid or untrusted fields (%j)', patch => {
    expect(parseGuestCardInput({ ...guest, email: 'priya@example.test', ...patch }).ok).toBe(false);
  });
});
