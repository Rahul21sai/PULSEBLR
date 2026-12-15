import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildEventJsonLd } from '../lib/events/seo';
import { priceLabel } from '../lib/format';
import Event from '../lib/models/Event';
import { scrapeUnstop } from '../lib/scrapers/adapters/unstop';
import { fetchJson } from '../lib/scrapers/core/http';
import { eventNodeToRawEvent } from '../lib/scrapers/core/jsonld';
import type { RawEvent } from '../lib/scrapers/core/types';
import { ingestEvents } from '../lib/scrapers/ingestion';
import { normalizeWithReport } from '../lib/scrapers/normalizer';

vi.mock('../lib/mongodb', () => ({ default: async () => undefined }));
vi.mock('../lib/scrapers/core/http', () => ({ fetchJson: vi.fn() }));
afterEach(() => vi.restoreAllMocks());

const opts = { baseUrl: 'https://example.org/events/database', source: 'meetup' };
function listing(extra: Record<string, unknown> = {}) {
  return eventNodeToRawEvent({ name: 'Database meetup', startDate: '2027-01-01', ...extra }, opts)!;
}
async function normalize(raw: RawEvent) {
  return (await normalizeWithReport([raw], true)).events[0];
}

describe('ticket prices from public listings', () => {
  it.each([undefined, 'TBA', 'TBA 2027', '50% off'])('preserves an unconfirmed fee (%s)', async price => {
    const event = await normalize(listing({ offers: { price }, description: 'Prizes worth ₹50,000' }));
    expect(event.isFree).toBeNull();
    expect(new Event(event).isFree).toBeNull();
    expect(priceLabel(event)).toBe('Price unconfirmed');
    const ld = buildEventJsonLd({ ...event, _id: 'example', startDateTime: event.startDateTime.toISOString(),
      endDateTime: undefined, registrationDeadline: undefined }, opts.baseUrl);
    expect(ld).not.toHaveProperty('offers');
  });

  it.each([{ offers: { price: 0 } }, { offers: { price: 'Free' } }, { isAccessibleForFree: true }])(
    'keeps explicit free admission despite unrelated text', async extra => {
      const event = await normalize(listing({ ...extra, description: 'Dinner tickets: ₹900' }));
      expect(priceLabel(event)).toBe('Free');
    });

  it('does not interpret the last letters of members plus agenda item 4 as Rs 4', async () => {
    const event = await normalize(listing({ description: '3. Other issues by members\n4. Action Items' }));
    expect(event.price).toBeUndefined();
    expect(event.isFree).toBeNull();
  });

  it('preserves the currency of the priced offer and keeps separate currencies out of ranges', async () => {
    const usd = { price: '19.50', priceCurrency: 'USD' };
    const event = await normalize(listing({ offers: [{ priceCurrency: 'INR', price: 'TBA' }, usd] }));
    expect(event).toMatchObject({ isFree: false, price: 19.5, currency: 'USD' });
    expect(priceLabel(event)).toBe('USD 19.5');
    expect(listing({ offers: { price: 'US$19.50' } })).toMatchObject({ price: 19.5, currency: 'USD' });
    expect(listing({ offers: { price: '$19.50', priceCurrency: 'INR' } }).price).toBeUndefined();
    const mixed = await normalize(listing({ offers: [usd, { priceCurrency: 'INR', price: 1500 }] }));
    expect(mixed.isFree).toBe(false);
    expect(mixed.price).toBeUndefined();
  });

  it('recognises an explicit text fee only when there is no adapter verdict', async () => {
    expect(await normalize(listing({ description: 'Registration fee: ₹1,250' })))
      .toMatchObject({ isFree: false, price: 1250, currency: 'INR' });
    const raw = listing({ description: 'Tickets from USD 19.50' });
    expect(await normalize(raw)).toMatchObject({ isFree: false, price: 19.5, currency: 'USD' });
    expect((await normalize({ ...raw, isFree: null })).isFree).toBeNull();
  });

  it('distinguishes an absent Unstop payment flag from false or zero', async () => {
    const data = [undefined, false, 0, true, 1].map((isPaid, id) => ({
      id, title: 'Engineering meetup', isPaid, locations: ['Bengaluru'], end_date: '2099-08-20',
    }));
    vi.mocked(fetchJson).mockResolvedValue({ data });
    const result = await scrapeUnstop();
    expect(result.events.map(event => event.isFree)).toEqual([null, true, true, false, false]);
  });

  it('upgrades unconfirmed listings without reusing a stale currency or erasing a confirmed price', async () => {
    const unknown = await normalize(listing());
    const stored = new Event({ ...unknown, currency: 'INR' });
    vi.spyOn(Event, 'findOne').mockResolvedValue(stored);
    vi.spyOn(stored, 'save').mockResolvedValue(stored);
    await ingestEvents([{ ...unknown, isFree: true }]);
    expect(stored.isFree).toBe(true);
    await ingestEvents([{ ...unknown, isFree: false }]);
    expect(priceLabel(stored)).toBe('Price unlisted');
    await ingestEvents([{ ...unknown, price: 25, currency: 'USD', isFree: false }, unknown]);
    expect(stored).toMatchObject({ isFree: false, price: 25, currency: 'USD' });
  });
});
