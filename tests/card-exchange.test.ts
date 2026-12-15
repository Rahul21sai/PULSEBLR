import { describe, expect, it } from 'vitest';
import { exchangeState } from '../lib/cards/exchange';
import { isExchangeToken } from '../lib/cards/exchange-token';

const now = new Date('2026-11-29T00:00:00Z');
const invite = { issuerId: 'issuer', expiresAt: new Date(now.getTime() + 1) };

describe('an exchange invitation', () => {
  it('recognizes the full capability, excluding URLs and truncated values', () => {
    expect(isExchangeToken('a'.repeat(43))).toBe(true);
    for (const value of [null, '', 'a'.repeat(42), 'a'.repeat(44), '/'.repeat(43)]) {
      expect(isExchangeToken(value)).toBe(false);
    }
  });
  it('is previewable before the owner and recipient consent to the exchange', () => {
    expect(exchangeState(invite, null, now)).toBe('open');
    expect(exchangeState(invite, 'recipient', now)).toBe('open');
    expect(exchangeState(invite, 'issuer', now)).toBe('own');
  });
  it('confirms guest receipt only to the host and closes the link to all other viewers', () => {
    const used = { ...invite, guestReceipt: 'a'.repeat(64) };
    expect(exchangeState(used, 'issuer', now)).toBe('accepted');
    for (const viewer of [null, 'member']) expect(() => exchangeState(used, viewer, now)).toThrow('used or has expired');
    expect(() => exchangeState(used, 'issuer', invite.expiresAt)).toThrow('used or has expired');
  });
  it('confirms receipt only to the participants, and expires at the exact cutoff', () => {
    const used = { ...invite, acceptedBy: 'recipient' };
    for (const viewer of ['issuer', 'recipient']) expect(exchangeState(used, viewer, now)).toBe('accepted');
    for (const viewer of [null, 'other']) expect(() => exchangeState(used, viewer, now)).toThrow('used or has expired');
    for (const viewer of [null, 'issuer', 'recipient']) expect(() => exchangeState(invite, viewer, invite.expiresAt)).toThrow('used or has expired');
  });
});
