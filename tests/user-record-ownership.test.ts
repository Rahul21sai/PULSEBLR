import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureUser } from '../lib/user-record';

const model = vi.hoisted(() => ({
  findOne: vi.fn(),
  findOneAndUpdate: vi.fn(),
}));
vi.mock('../lib/models/User', () => ({ default: model }));

describe('account record ownership', () => {
  beforeEach(() => vi.resetAllMocks());

  it('keeps the card and calendar token on their existing subject', async () => {
    const original = { googleId: 'existing', card: { token: 'card' }, calendarFeed: { token: 'feed' } };
    model.findOne.mockResolvedValue(original);
    expect(await ensureUser('existing', 'new@example.com')).toBe(original);
    expect(model.findOne).toHaveBeenCalledWith({ googleId: 'existing' });
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('creates a separate record when the verified address is already assigned', async () => {
    const owned = { googleId: 'second' };
    model.findOne.mockResolvedValue(null);
    model.findOneAndUpdate
      .mockReturnValueOnce({ orFail: vi.fn().mockRejectedValue({ code: 11000, keyPattern: { email: 1 } }) })
      .mockReturnValueOnce({ orFail: vi.fn().mockResolvedValue(owned) });
    expect(await ensureUser('second', ' Shared@Example.com ', 'Second')).toBe(owned);
    expect(model.findOne.mock.calls).toEqual([[{ googleId: 'second' }], [{ googleId: 'second' }]]);
    const calls = model.findOneAndUpdate.mock.calls;
    expect(calls.map(([filter]) => filter)).toEqual([{ googleId: 'second' }, { googleId: 'second' }]);
    expect(calls[0][1]).toEqual({ $setOnInsert: { email: 'shared@example.com', name: 'Second' } });
    expect(calls[1][1]).toEqual({
      $setOnInsert: { email: expect.stringMatching(/^[a-f0-9]{64}@placeholder\.invalid$/), name: 'Second' },
    });
  });

  it('returns the subject-owned winner of a concurrent creation', async () => {
    const winner = { googleId: 'same' };
    model.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(winner);
    model.findOneAndUpdate.mockReturnValueOnce({
      orFail: vi.fn().mockRejectedValue({ code: 11000, keyPattern: { googleId: 1 } }),
    });
    expect(await ensureUser('same')).toBe(winner);
    expect(model.findOne.mock.calls).toEqual([[{ googleId: 'same' }], [{ googleId: 'same' }]]);
  });
});
