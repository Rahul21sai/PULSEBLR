import { afterEach, describe, expect, it, vi } from 'vitest';
import { readReviewedEvents, reviewedEditionFor } from '../lib/scrapers/adapters/reviewed-events';
import reviewedEvents from '../lib/scrapers/data/reviewed-events.json';
import Event from '../lib/models/Event';
import { normalizeEvent } from '../lib/scrapers/normalizer';
import { ingestEvents } from '../lib/scrapers/ingestion';
import { priceLabel } from '../lib/format';
import { buildEventJsonLd } from '../lib/events/seo';
import { toMcpEventRow } from '../lib/mcp/serialize';
import type { TaggingInput } from '../lib/llm/tagger';

vi.mock('../lib/mongodb', () => ({ default: async () => undefined }));
vi.mock('../lib/llm/tagger', async importOriginal => {
  const tagger = await importOriginal<typeof import('../lib/llm/tagger')>();
  return { ...tagger, tagEventsWithReport: (inputs: TaggingInput[]) =>
    tagger.tagEventsWithReport(inputs, { skipLlm: true }) };
});

const now = new Date('2026-11-29T12:00:00+05:30');
const row = {
  id: 'databases-december', title: 'Database meetup', organizer: 'Database community',
  city: 'Bengaluru', publicEventUrl: 'https://events.example.org/database/december',
  venue: 'Whitefield', date: '2026-12-05', description: 'Technical sessions on database engines.',
};
afterEach(() => vi.restoreAllMocks());

describe('reviewed public events', () => {
  it('validates every row committed to the daily scraper, including past editions', () => {
    expect(readReviewedEvents(reviewedEvents, now).errors).toEqual([]);
  });

  it('resolves India time, keeps unknown clocks unknown and stops replaying past editions', () => {
    const timed = { ...row, startTime: '00:15', endTime: '08:30' };
    const event = readReviewedEvents([timed], now).events[0];
    expect(event.startDateTime.toISOString()).toBe('2026-12-04T18:45:00.000Z');
    expect(event.endDateTime?.toISOString()).toBe('2026-12-05T03:00:00.000Z');
    expect(readReviewedEvents([timed], event.endDateTime).events).toEqual([]);
    const dateOnly = readReviewedEvents([row], new Date('2026-12-05T23:59:00+05:30')).events[0];
    expect(dateOnly.dateOnlyStart).toBe(true);
    expect(dateOnly.endDateTime).toBeUndefined();
    expect(readReviewedEvents([row], new Date('2026-12-06T00:00:00+05:30')).events).toEqual([]);
  });

  it('rejects malformed rows and private links without blocking valid neighbors', () => {
    const bad = [
      { ...row, date: '2026-02-30' }, { ...row, startTime: '25:00' },
      { ...row, startTime: '12:00', endTime: '10:00' }, { ...row, city: 'Pune' },
      { ...row, publicEventUrl: 'https://outlook.office.com/mail/inbox/id/123' },
      { ...row, publicEventUrl: row.publicEventUrl + '?token=abc' },
      { ...row, mailBody: 'private' }, { ...row, description: 'Contact me@elsewhere.com' },
    ];
    const result = readReviewedEvents([...bad, row, { ...row, id: 'alias' }, row], now);
    expect(result.errors).toHaveLength(bad.length + 2);
    expect(result.events).toHaveLength(1);
    expect(result.errors.join(' ')).not.toContain('elsewhere');
  });

  it('accepts strictly canonical public edition IDs in known organizer URLs', () => {
    for (const url of ['https://msevents.microsoft.com/event?id=3264107890',
      'https://www.goavo.ai/meetups/view/?slug=reality-check-bangalore-edition-d7b119fd']) {
      expect(readReviewedEvents([{ ...row, publicEventUrl: url }], now).errors).toEqual([]);
      expect(readReviewedEvents([{ ...row, publicEventUrl: url + '&token=abc' }], now).events).toHaveLength(0);
    }
  });

  it('allows a new edition on the same URL, with a separate stable ID', () => {
    const result = readReviewedEvents([row, { ...row, date: '2027-12-05', id: 'next-edition' }], now);
    expect(result.errors).toEqual([]);
    expect(result.events.map(e => e.sourceEventId)).toEqual(['reviewed:databases-december','reviewed:next-edition']);
    const first = readReviewedEvents([reviewedEvents[0]], new Date(0)).events[0];
    expect(reviewedEditionFor(first)).toBe(first.sourceEventId);
    const nextWeek = new Date(+first.startDateTime + 7 * 86400000);
    expect(reviewedEditionFor({ ...first, startDateTime: nextWeek })).toBeUndefined();
    expect(reviewedEditionFor({ ...first, title: 'Another workshop' })).toBeUndefined();
    if (!first.dateOnlyStart) {
      expect(reviewedEditionFor({ ...first, startDateTime: new Date(+first.startDateTime + 3600000) })).toBeUndefined();
    }
  });

  it('keeps unconfirmed pricing out of free filters, SEO offers, and public labels', async () => {
    const raw = readReviewedEvents([row], now).events[0];
    const normalized = await normalizeEvent(raw);
    expect(normalized.isFree).toBeNull();
    const display = { ...normalized, _id: 'example', startDateTime: normalized.startDateTime.toISOString(),
      endDateTime: undefined, registrationDeadline: undefined };
    expect(priceLabel(display)).toBe('Price unconfirmed');
    expect(buildEventJsonLd(display, raw.sourceUrl)).not.toHaveProperty('offers');
    expect(toMcpEventRow(display).isFree).toBeNull();
  });

  it('keeps a live platform reschedule on replay of a reviewed edition', async () => {
    const data = await normalizeEvent(readReviewedEvents([row], now).events[0]);
    const live = new Event({ ...data, source: 'bevy', sourceEventId: 'bevy-99', reviewedEditionId: data.sourceEventId,
      title: 'Updated title', startDateTime: new Date('2026-12-07T09:30:00+05:30') });
    const lookup = vi.spyOn(Event, 'findOne').mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValue(live);
    const result = await ingestEvents([data]);
    expect(lookup.mock.calls[2][0]).toMatchObject({ reviewedEditionId: data.sourceEventId,
      createdByUserId: { $exists: false } });
    expect(result.duplicates).toBe(1);
    expect(live.sourceEventId).toBe('bevy-99');
    expect(live.startDateTime.toISOString()).toBe('2026-12-07T04:00:00.000Z');
  });

  it('preserves the saved event id when a live platform takes over its reviewed occurrence', async () => {
    const raw = readReviewedEvents([row], now).events[0];
    const original = await normalizeEvent(raw);
    const stored = new Event({ ...original, reviewedEditionId: original.sourceEventId });
    const storedId = String(stored._id);
    vi.spyOn(stored, 'save').mockResolvedValue(stored);
    vi.spyOn(Event, 'findOne').mockResolvedValue(stored);
    const live = await normalizeEvent({ ...raw, title: 'Updated database meetup', source: 'bevy',
      sourceEventId: 'bevy-99', venue: 'Whitefield convention centre',
      startDateTime: new Date('2026-12-06T09:30:00+05:30'), dateOnlyStart: false,
      isFree: true, sourceUrl: 'https://community.example.org/database/december' });
    expect((await ingestEvents([live])).crossSourceMerged).toBe(1);
    expect(stored).toMatchObject({ reviewedEditionId: original.sourceEventId, source: 'bevy',
      sourceEventId: 'bevy-99', venue: live.venue, title: live.title, startDateTime: live.startDateTime });
    expect(String(stored._id)).toBe(storedId);
    expect((await ingestEvents([original])).duplicates).toBe(1);
    expect(stored.startDateTime).toEqual(live.startDateTime);
  });

  it('applies a corrected schedule to a reviewed-only listing through its stable edition ID', async () => {
    const before = await normalizeEvent(readReviewedEvents([row], now).events[0]);
    const stored = new Event({ ...before, reviewedEditionId: before.sourceEventId });
    vi.spyOn(stored, 'save').mockResolvedValue(stored);
    vi.spyOn(Event, 'findOne').mockResolvedValue(stored);
    const correction = { ...row, date: '2026-12-06', startTime: '18:30', endTime: '20:00', venue: 'Indiranagar' };
    const updated = await normalizeEvent(readReviewedEvents([correction], now).events[0]);
    expect((await ingestEvents([updated])).updated).toBe(1);
    expect(stored).toMatchObject({ startDateTime: updated.startDateTime, endDateTime: updated.endDateTime,
      dateOnlyStart: false, venue: correction.venue, reviewedEditionId: before.sourceEventId });
  });
});
