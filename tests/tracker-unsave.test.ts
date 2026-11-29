import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { DELETE } from '@/app/api/tracker/route';
import { unsaveFromTracker } from '@/lib/tracker/save-intent';

const { database, signedIn, deleteOne, exists } = vi.hoisted(() => ({
  database: vi.fn(),
  signedIn: vi.fn(),
  deleteOne: vi.fn(),
  exists: vi.fn(),
}));
vi.mock('@/lib/auth-helpers', () => ({ getCurrentUserId: signedIn }));
vi.mock('@/lib/mongodb', () => ({ default: database }));
vi.mock('@/lib/models/TrackerEntry', () => ({ default: { deleteOne, exists } }));

const eventId = '000000000000000000000123';

function request(owner = 'alice', id = eventId) {
  return new NextRequest(`https://pulseblr.test/api/tracker?eventId=${id}`, {
    method: 'DELETE', headers: { 'X-PulseBLR-Tracker-Owner': owner },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  signedIn.mockResolvedValue('alice');
});

describe('removing a saved event', () => {
  it('guards auth, account changes and bad input before touching Mongo', async () => {
    signedIn.mockResolvedValueOnce(null);
    expect((await DELETE(request())).status).toBe(401);
    expect((await DELETE(request('bob'))).status).toBe(412);
    expect((await DELETE(request('alice', 'invalid'))).status).toBe(400);
    expect(database).not.toHaveBeenCalled();
  });

  it('atomically scopes bookmark deletion to the signed-in user and pristine entries', async () => {
    deleteOne.mockResolvedValue({ deletedCount: 1 });
    expect((await DELETE(request())).status).toBe(204);
    expect(deleteOne).toHaveBeenCalledExactlyOnceWith({
      userId: 'alice',
      eventId,
      status: { $in: ['New', 'Interested'] },
      notes: { $in: ['', null] },
      outcome: { $in: ['', null] },
      appliedAt: null,
      'connections.0': { $exists: false },
    });
    expect(exists).not.toHaveBeenCalled();
  });

  it('keeps a progressed or annotated entry and accepts a repeated removal', async () => {
    deleteOne.mockResolvedValue({ deletedCount: 0 });
    exists.mockResolvedValueOnce({ _id: 'a-tracker-entry' }).mockResolvedValueOnce(null);
    expect((await DELETE(request())).status).toBe(409);
    expect((await DELETE(request())).status).toBe(204);
    expect(exists).toHaveBeenCalledWith({ userId: 'alice', eventId });
  });

  it.each([[204, 'removed'], [409, 'manage-tracker'], [401, 'unauthorized'], [412, 'changed-account'], [500, 'error']])(
    'handles server status %d so the control can preserve the saved state on failure',
    async (status, result) => {
      const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: Number(status) }));
      vi.stubGlobal('fetch', fetchMock);
      expect(await unsaveFromTracker(eventId, 'alice')).toBe(result);
      expect(fetchMock).toHaveBeenCalledExactlyOnceWith(`/api/tracker?eventId=${eventId}`, {
        method: 'DELETE', headers: { 'X-PulseBLR-Tracker-Owner': 'alice' },
      });
    },
  );
});
