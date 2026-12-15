import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildEventFilter } from '../lib/events/query';
import { directoryHref, publicDirectoryQuery, readDirectorySearch } from '../lib/events/public-directory';

describe('guest event directory', () => {
  afterEach(() => { vi.useRealTimers(); });
  const now = new Date('2026-12-15T19:00:00Z'); // Wednesday 00:30 in Bengaluru

  it('does not let query strings widen the public, current tech event scope', () => {
    const params = readDirectorySearch({
      techOnly: 'false', includeDeleted: 'true', includePast: 'true', from: '2000-01-01',
      mine: 'true', followed: 'true', viewerId: 'other', publicOnly: 'false', sort: 'foryou',
    });
    expect(directoryHref(params)).toBe('/events');
    expect(publicDirectoryQuery(params, now)).toEqual({
      filter: buildEventFilter({ techOnly: true, includeOngoing: true }, null, now),
      sort: { connectionScore: -1, startDateTime: 1, _id: 1 },
    });
  });

  it('keeps the date sort shareable and rejects stray non-tech category tags', () => {
    const params = readDirectorySearch({ sort: 'soonest', category: 'Health/Fitness' });
    expect(directoryHref(params)).toBe('/events?sort=soonest');
    expect(publicDirectoryQuery(params, now).sort).toEqual({ startDateTime: 1, _id: 1 });
    expect(readDirectorySearch({ category: 'Arts/Culture' }).category).toBe('');
  });

  it('round-trips exact company names, active facets and pagination in a shared link', () => {
    const filters = readDirectorySearch({
      companyName: 'Tech, Bengaluru & Co', area: 'Indiranagar', category: 'AI/ML', format: 'offline',
      tier: 'flagship', isFree: 'true', page: '2', sort: 'popular',
    });
    const url = new URL(directoryHref(filters), 'https://example.test');
    expect(url.searchParams.get('companyName')).toBe(filters.company);
    expect(readDirectorySearch(Object.fromEntries(url.searchParams))).toEqual(filters);
    const { filter, sort } = publicDirectoryQuery(filters, now);
    expect(filter).toMatchObject({
      companies: { $in: [filters.company] }, tier: { $in: ['flagship'] },
      area: { $in: ['Indiranagar'] }, category: { $in: ['AI/ML'] }, format: 'offline', isFree: true,
    });
    expect(sort).toEqual({ attendeeCount: -1, startDateTime: 1, _id: 1 });
    expect(directoryHref(readDirectorySearch({ company: 'Google' }))).toBe('/events?company=Google');
  });

  it('keeps ongoing events today and uses midnight IST for tomorrow', () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const today = publicDirectoryQuery(readDirectorySearch({ when: 'today' }), now);
    const tomorrow = publicDirectoryQuery(readDirectorySearch({ when: 'tomorrow' }), now);
    const to = new Date('2026-12-16T18:30:00Z');
    expect(today.filter).toEqual(buildEventFilter({ techOnly: true, includeOngoing: true, to }, null, now));
    expect(tomorrow.filter).toEqual(buildEventFilter({
      techOnly: true, includeOngoing: true, from: to, to: new Date('2026-12-17T18:30:00Z'),
    }, null, now));
  });

  it('bounds free text and pages, ignores unknown options and skips one-letter searches', () => {
    const invalid = readDirectorySearch({ page: '-3', format: 'private', when: 'past', q: [' x ', 'second'] });
    expect(invalid).toMatchObject({ page: 1, format: '', when: '', q: 'x' });
    expect(publicDirectoryQuery(invalid, now)).toEqual(publicDirectoryQuery(readDirectorySearch({}), now));
    expect(readDirectorySearch({ q: 'a'.repeat(105), page: '100000' }).q).toHaveLength(100);
    expect(readDirectorySearch({ page: '100000' }).page).toBe(1);
    expect(readDirectorySearch({ q: 'cl\0oud' }).q).toBe('cloud');
  });

  it('requires all search words while preserving quoted phrases and single-word prefixes', () => {
    const lookup = (q: string) => publicDirectoryQuery(readDirectorySearch({ q }), now).filter;
    expect(lookup('Pitch    Days').$text).toEqual({ $search: '"Pitch" "Days"' });
    expect(lookup('cloud security').$text).toEqual({ $search: '"cloud" "security"' });
    expect(lookup('AI & ML').$text).toEqual({ $search: '"AI" "ML"' });
    expect(lookup('"cloud security"').$text).toEqual({ $search: '"cloud security"' });
    expect(lookup('cloud -sales').$text).toEqual({ $search: 'cloud -sales' });
    expect(lookup('kuber').$text).toBeUndefined();
  });
});
