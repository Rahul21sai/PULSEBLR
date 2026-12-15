import { afterEach, describe, expect, it, vi } from 'vitest';
import { onlyMailRecipient } from '../scripts/mail-recipient';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('digest and reminder recipient selection', () => {
  it('leaves the scheduled audience intact when --only is absent', () => {
    expect(onlyMailRecipient([])).toBeUndefined();
    expect(onlyMailRecipient(['--dry', '--max-events=2'])).toBeUndefined();
  });

  it('preserves the full mailbox, including plus tags and equals signs', () => {
    expect(onlyMailRecipient(['--dry', '--only=reader+test=1@example.org'])).toBe('reader+test=1@example.org');
  });

  it.each([
    ['--only'],
    ['--only', 'reader@example.org'],
    ['--only='],
    ['--only=   '],
    ['--only=reader'],
    ['--only=reader@example.org,other@example.org'],
    ['--only=reader@example.org', '--only=other@example.org'],
    ['--only=', '--only=reader@example.org'],
    ['--ONLY=reader@example.org'],
  ])('stops before delivery for a malformed selector %s', (...args) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation(code => { throw new Error(`exit ${code}`); });
    expect(() => onlyMailRecipient(args)).toThrow('exit 2');
    expect(log).toHaveBeenCalledWith('Use --only=me@example.com exactly once to target one subscriber.');
  });
});
