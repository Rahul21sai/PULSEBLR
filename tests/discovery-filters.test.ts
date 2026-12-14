import { describe, expect, it } from 'vitest';
import sift from 'sift';
import { countActive, EMPTY_FILTERS, readFilters, writeFilters } from '@/app/components/FilterRail';
import { buildEventFilter, parseEventParams, venueFacetCounts } from '@/lib/events/query';

describe('Discover filters', () => {
  it('shares the exact company, venue and tier selection between the URL and the API', () => {
    const params = new URLSearchParams({
      company: 'Amazon,Microsoft', venue: 'Four Points by Sheraton Bengaluru, Whitefield',
      tier: 'flagship', audience: 'founders', perks: 'lunch,swag', publicOnly: 'true',
    });
    const filters = readFilters(params);
    expect(countActive(filters)).toBe(8);
    const request = new URLSearchParams();
    writeFilters(request, filters);
    expect(readFilters(request)).toEqual(filters);
    expect(parseEventParams(request)).toMatchObject({
      company: ['Amazon', 'Microsoft'], tier: ['flagship'], audience: ['founders'],
      perks: ['lunch', 'swag'], venue: params.get('venue'),
    });
    expect(request.get('publicOnly')).toBe('true');
  });

  it('preserves a canonical company name containing a comma in a multi-selection', () => {
    const companies = ['Friends of Figma, Bangalore', 'Amazon'];
    const params = new URLSearchParams();
    writeFilters(params, { ...EMPTY_FILTERS, companies });
    expect(readFilters(params).companies).toEqual(companies);
    expect(parseEventParams(params).company).toEqual(companies);
  });

  it('leaves defaults unfiltered and ignores a legacy techOnly override', () => {
    const filters = readFilters(new URLSearchParams('techOnly=false&venue=&tier='));
    expect(filters).toBe(EMPTY_FILTERS);
    const request = new URLSearchParams();
    writeFilters(request, filters);
    expect(request.toString()).toBe('');
  });

  it('counts and matches the same venue aliases without accepting generic ballroom names', () => {
    const name = 'JW Marriott Hotel Bengaluru';
    const rows = [
      { _id: 'Grand Ballroom, JW Marriott, Bangalore', count: 1 },
      { _id: name, count: 2 },
      { _id: 'Grand Ballroom', count: 3 },
      { _id: 'Other JW Marriott Bangalorean Hotel', count: 4 },
    ];
    expect(venueFacetCounts(rows)[name]).toBe(3);
    const filter = buildEventFilter({ venue: 'JW Marriott UB City', tier: ['flagship'], includePast: true }, null);
    const matches = sift(filter);
    expect(rows.map(row => matches({ venue: row._id, tier: 'flagship' }))).toEqual([true, true, false, false]);
    expect(matches({ title: name, tier: 'flagship' })).toBe(false);
    expect(matches({ venue: name, tier: 'community' })).toBe(false);
    expect(matches({ venue: name, tier: 'flagship', visibility: 'private' })).toBe(false);
  });

  it('recognizes an organizer venue followed by its street instead of the city', () => {
    const counts = venueFacetCounts([{ _id: 'Artezia Hotel, 56 Palace Road', count: 1 }]);
    expect(counts['Artezia Bengaluru']).toBe(1);
  });

  it('treats free-form venue input as a literal phrase, including regex characters', () => {
    const { venue } = buildEventFilter({ venue: 'Hall (A).*' }, null);
    expect(venue).toBeInstanceOf(RegExp);
    expect((venue as RegExp).test('Hall A, Bangalore')).toBe(false);
    expect((venue as RegExp).test('West wing, Hall (A).*')).toBe(true);
  });
});
