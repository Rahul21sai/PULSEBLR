import { describe, expect, it } from 'vitest';
import { legacyTrackerContactKey, repeatIdentityBridge } from '../lib/helpers/repeat-identity';

describe('legacy repeat identity bridge', () => {
  it('joins a prior channel and a later card through their persisted person', () => {
    const bridge = repeatIdentityBridge([
      { personId: 'one', contactKey: 'li:asha' },
      { personId: 'one', contactKey: 'card:profile' },
    ]);
    expect(bridge.get('li:asha')).toBe('person:one');
    expect(bridge.get('card:profile')).toBe('person:one');
  });
  it('declines a strong alias shared by two distinct source profiles', () => {
    const bridge = repeatIdentityBridge([
      { personId: 'one', aliases: ['li:shared'] },
      { personId: 'two', aliases: ['li:shared'] },
    ]);
    expect(bridge.has('li:shared')).toBe(false);
  });
  it('keeps equally named source cards distinct without inventing name aliases', () => {
    const bridge = repeatIdentityBridge([
      { personId: 'one', contactKey: 'card:first' },
      { personId: 'two', contactKey: 'card:second' },
    ]);
    expect(bridge.has('nm:asha')).toBe(false);
  });
  it('retains a source-less primary key and refuses ambiguous ownership', () => {
    expect(repeatIdentityBridge([{ contactKey: 'nm:asha' }]).get('nm:asha')).toBe('key:nm:asha');
    expect(repeatIdentityBridge([
      { contactKey: 'li:shared' },
      { personId: 'one', aliases: ['li:shared'] },
    ]).has('li:shared')).toBe(false);
  });
  it('does not bridge historical weak contacts after their person gains a card identity', () => {
    const bridge = repeatIdentityBridge([
      { personId: 'one', contactKey: 'nm:asha' },
      { personId: 'one', aliases: ['card:cp_AbCdEfGhIjKlMnOpQrSt_9', 'li:asha', 'nm:asha'] },
    ]);
    expect(bridge.has('nm:asha')).toBe(false);
    expect(bridge.get('li:asha')).toBe('person:one');
  });
});

describe('legacy tracker identity adapter', () => {
  it('canonicalises pasted LinkedIn profile URLs before deriving a key', () => {
    expect(legacyTrackerContactKey({ name: 'Asha', linkedin: 'https://www.linkedin.com/in/Asha?fromQR=1' })).toBe('li:asha');
    expect(legacyTrackerContactKey({ name: 'Asha', linkedin: 'linkedin.com/in/Asha' })).toBe('li:asha');
    expect(legacyTrackerContactKey({ name: 'Asha', linkedin: '@asha' })).toBe('li:asha');
  });
  it('uses the shared weak fallback when no profile slug is available', () => {
    expect(legacyTrackerContactKey({ name: 'José Sharma', linkedin: 'https://www.linkedin.com/company/example' })).toBe('nm:jose sharma');
  });
});
