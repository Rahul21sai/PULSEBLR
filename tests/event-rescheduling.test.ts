import { afterEach, describe, expect, it, vi } from 'vitest';
import Event from '@/lib/models/Event';
import { normalizeWithReport } from '@/lib/scrapers/normalizer';
import { ingestEvents } from '@/lib/scrapers/ingestion';
import { scrapedEnd } from '@/lib/events/date-range';
import { toEventDetail } from '@/lib/events/serialize';
import { hasEnded, isHappeningNow } from '@/lib/format';

vi.mock('@/lib/mongodb', () => ({ default: async () => undefined }));
afterEach(() => { vi.restoreAllMocks(); });

const start = new Date('2027-01-09T08:30Z');
const end = new Date('2027-01-09T12:30Z');
const oldEnd = new Date('2026-12-05T12:30Z');
async function fixture() {
  const { events: [event] } = await normalizeWithReport([{
    source: 'luma', sourceEventId: 'evt-123', sourceUrl: 'https://luma.com/example',
    title: 'AI engineering workshop', description: 'Developer meetup in Bengaluru',
    startDateTime: start, endDateTime: end, rawFormat: 'offline',
  }], true);
  const stored = new Event(event);
  vi.spyOn(stored, 'save').mockResolvedValue(stored);
  return { event, stored };
}

describe('event schedule integrity', () => {
  it.each([end, undefined, oldEnd])('replaces the old pair on a Luma reschedule to %s', async nextEnd => {
    const { event, stored } = await fixture();
    stored.startDateTime = new Date('2026-12-05T08:30Z');
    stored.endDateTime = oldEnd;
    const originalId = String(stored._id);
    vi.spyOn(Event, 'findOne').mockResolvedValueOnce(null).mockResolvedValue(stored);
    expect(await ingestEvents([{ ...event, endDateTime: nextEnd }])).toMatchObject({ updated: 1, inserted: 0 });
    expect(String(stored._id)).toBe(originalId);
    expect(stored.startDateTime).toEqual(start);
    expect(stored.endDateTime).toEqual(nextEnd === end ? end : undefined);
  });

  it('drops the old end even if a move to an earlier date leaves a plausible interval', async () => {
    const { event, stored } = await fixture();
    stored.startDateTime = new Date('2027-01-10T08:30Z');
    stored.endDateTime = new Date('2027-01-10T12:30Z');
    vi.spyOn(Event, 'findOne').mockResolvedValueOnce(null).mockResolvedValue(stored);
    await ingestEvents([{ ...event, endDateTime: undefined }]);
    expect(stored.endDateTime).toBeUndefined();
  });

  it('repairs an end-only edit on the exact hash, retaining it on a partial re-sighting', async () => {
    const { event, stored } = await fixture();
    stored.endDateTime = new Date('2027-01-09T09:30Z');
    vi.spyOn(Event, 'findOne').mockResolvedValue(stored);
    await ingestEvents([event]);
    expect(stored.endDateTime).toEqual(end);
    await ingestEvents([{ ...event, endDateTime: undefined }]);
    expect(stored.endDateTime).toEqual(end);
  });

  it('does not borrow a different start’s end or let a date-only replay erase precision', async () => {
    const { event, stored } = await fixture();
    stored.dateOnlyStart = false;
    stored.endDateTime = undefined;
    vi.spyOn(Event, 'findOne').mockResolvedValueOnce(null).mockResolvedValue(stored);
    await ingestEvents([{ ...event, dateOnlyStart: true,
      startDateTime: new Date('2027-01-09T00:00Z'), endDateTime: new Date('2027-01-09T19:00Z') }]);
    expect(stored.startDateTime).toEqual(start);
    expect(stored.endDateTime).toBeUndefined();
  });

  it('rejects broken ends and preserves overnight and 30-day meetings', () => {
    expect(scrapedEnd(start, new Date(NaN))).toBeUndefined();
    expect(scrapedEnd(start, oldEnd)).toBeUndefined();
    expect(scrapedEnd(start, new Date(+start + 31 * 86400000))).toBeUndefined();
    for (const days of [1, 30]) {
      const later = new Date(+start + days * 86400000);
      expect(scrapedEnd(start, later)).toEqual(later);
    }
  });

  it('hides a stale end and keeps a future listing open, without extending registration after the start', () => {
    expect(toEventDetail({ startDateTime: start, endDateTime: oldEnd }, null).endDateTime).toBeUndefined();
    expect(hasEnded(start, oldEnd, false, +start - 1)).toBe(false);
    expect(hasEnded(start, oldEnd, false, +start + 1)).toBe(true);
    expect(isHappeningNow(start, oldEnd, +start + 1)).toBe(true);
    expect(hasEnded(start, oldEnd, true, +start + 1)).toBe(false);
    expect(hasEnded(start, oldEnd, true, +start + 86400000)).toBe(true);
  });
});
