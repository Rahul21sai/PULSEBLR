import { afterEach, describe, expect, it, vi } from 'vitest';
import mongoose, { Types } from 'mongoose';
import { detectRepeatConnections, getPendingFollowUps } from '../lib/helpers/phase6';

vi.mock('../lib/mongodb', () => ({ default: async () => undefined }));

// Import only the dashboard helper. Importing Folder here would mask the cold-start
// failure. Keep Mongoose's real queries and populate logic, replacing only the I/O.
const userId = 'dashboard-viewer';

function loadFixture() {
  const folders = ['Design meetup', 'Cloud meetup'].map(name => ({
    _id: new Types.ObjectId(), name, userId,
  }));
  const contacts = [...folders, null].map(folder => ({
    _id: new Types.ObjectId(),
    name: 'Sample contact',
    contactKey: 'li:example',
    userId,
    folderId: folder?._id ?? new Types.ObjectId(),
    followUpAt: new Date(0),
  }));

  function rows(model: string, records: object[]) {
    const collection: { find: (filter: object) => unknown } = mongoose.model(model).collection;
    return vi.spyOn(collection, 'find').mockImplementation(() => ({
      toArray: async () => records.map(row => ({ ...row })),
    }));
  }

  rows('Contact', contacts);
  rows('TrackerEntry', []);
  rows('Event', []);
  rows('Person', []);
  return rows('Folder', folders);
}

describe('dashboard folder lookup on a fresh server', () => {
  afterEach(() => vi.restoreAllMocks());

  it('groups repeat encounters and ignores a deleted folder', async () => {
    const folders = loadFixture();
    const repeats = await detectRepeatConnections(userId);
    expect(repeats).toMatchObject([{ eventCount: 2, places: ['Design meetup', 'Cloud meetup'] }]);
    expect(folders.mock.calls[0][0]).toMatchObject({ userId });
  });

  it('loads due follow-ups with the same folder ownership filter', async () => {
    const folders = loadFixture();
    const followUps = await getPendingFollowUps(userId);
    expect(followUps.map(item => item.eventTitle)).toEqual(['Design meetup', 'Cloud meetup', 'Unknown event']);
    expect(folders.mock.calls[0][0]).toMatchObject({ userId });
  });
});
