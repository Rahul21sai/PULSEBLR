import { describe, expect, it } from 'vitest';
import { cardProfileKey, isCardProfileId, profileIdForCard } from '../lib/cards/profile-id';
import { newCardProfileId } from '../lib/cards/profile-id-server';

const id = 'cp_AbCdEfGhIjKlMnOpQrSt_9';

describe('published card identity', () => {
  it('recognizes only the public profile identifier namespace', () => {
    expect(isCardProfileId(id)).toBe(true);
    expect(cardProfileKey(id)).toBe(`card:${id}`);
    for (const value of [null, undefined, '', '1234567890', '507f1f77bcf86cd799439011', 'AbCdEfGhIjKlMnOpQrSt_9', `${id}?event=secret`, 'cp_bad']) {
      expect(isCardProfileId(value)).toBe(false);
      expect(cardProfileKey(value)).toBeNull();
    }
  });
  it('generates independent 128-bit public ids using the server generator', () => {
    const first = newCardProfileId();
    const second = newCardProfileId();
    expect(isCardProfileId(first)).toBe(true);
    expect(Buffer.from(first.slice(3), 'base64url')).toHaveLength(16);
    expect(second).not.toBe(first);
  });
  it('retains a valid id without calling the factory when URL tokens change', () => {
    let created = 0;
    const factory = () => { created++; return 'cp_ZyXwVuTsRqPoNmLkJiHg_9'; };
    const before = { profileId: id, token: 'old-capability' };
    const after = { ...before, token: 'new-capability' };
    expect(profileIdForCard(before, factory)).toBe(id);
    expect(profileIdForCard(after, factory)).toBe(id);
    expect(created).toBe(0);
  });
  it('initializes absent legacy identity and refuses a malformed factory result', () => {
    expect(profileIdForCard({}, () => id)).toBe(id);
    expect(() => profileIdForCard({}, () => 'google-id')).toThrow();
  });
});
