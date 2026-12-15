import { describe, expect, it } from 'vitest';
import {
  mergeWorkspacePeopleParams,
  peopleCardView,
  peopleDirectoryHref,
  preserveWorkspacePeopleParams,
  readWorkspacePeopleParams,
} from '@/lib/people/workspace-query';

describe('People directory layout', () => {
  it('defaults to cards, honours old card links and keeps embedded lists compact', () => {
    for (const query of ['', 'view=cards', 'view=unknown', 'company=Example']) {
      expect(peopleCardView(new URLSearchParams(query), false)).toBe(true);
      expect(peopleCardView(new URLSearchParams(query), true)).toBe(false);
    }
    expect(peopleCardView(new URLSearchParams('view=list'), false)).toBe(false);
  });

  it('preserves the chosen view and filters on return without changing the API query', () => {
    const filters = new URLSearchParams('q=Ada+L&sort=met');
    expect(peopleDirectoryHref(filters, false)).toBe('/people?q=Ada+L&sort=met&view=list');
    expect(peopleDirectoryHref(filters, true)).toBe('/people?q=Ada+L&sort=met');
    expect(filters.has('view')).toBe(false);
    expect(peopleDirectoryHref(new URLSearchParams('view=cards'), true)).toBe('/people');
  });
});

describe('combined workspace People query boundary', () => {
  it('reads only prefixed People filters without reusing public feed search', () => {
    const search = new URLSearchParams('q=events&company=public&people.q=private+note&people.company=IBM&people.eventId=event-a&people.sort=met');
    expect([...readWorkspacePeopleParams(search)]).toEqual([
      ['q', 'private note'], ['company', 'IBM'], ['eventId', 'event-a'], ['sort', 'met'],
    ]);
    expect(search.get('q')).toBe('events');
  });

  it('replaces People filters while retaining feed filters and repeated values', () => {
    const base = new URLSearchParams('q=events&area=North&area=South&people.q=old&people.tag=old');
    const people = new URLSearchParams('q=private&tag=backend&eventId=event-b');
    const result = mergeWorkspacePeopleParams(base, people);
    expect(result.get('q')).toBe('events');
    expect(result.getAll('area')).toEqual(['North', 'South']);
    expect(result.get('people.q')).toBe('private');
    expect(result.get('people.tag')).toBe('backend');
    expect(result.get('people.eventId')).toBe('event-b');
    expect(base.get('people.q')).toBe('old');
    expect(people.get('eventId')).toBe('event-b');
  });

  it('clears only the People query namespace', () => {
    const result = mergeWorkspacePeopleParams(
      new URLSearchParams('q=events&when=week&people.q=private&people.sort=met'),
      new URLSearchParams(),
    );
    expect(result.toString()).toBe('q=events&when=week');
  });

  it('keeps the latest People selection when a feed URL writer regenerates its filters', () => {
    const current = new URLSearchParams('q=old&people.q=private&people.eventId=event-b&people.repeatOnly=true');
    const generated = new URLSearchParams('q=new&when=month');
    const result = preserveWorkspacePeopleParams(current, generated);
    expect(result.get('q')).toBe('new');
    expect(result.get('when')).toBe('month');
    expect(result.get('people.q')).toBe('private');
    expect(result.get('people.eventId')).toBe('event-b');
    expect(result.get('people.repeatOnly')).toBe('true');
    expect(generated.has('people.q')).toBe(false);
  });

  it('does not restore a cleared event from an earlier generated URL', () => {
    const result = preserveWorkspacePeopleParams(
      new URLSearchParams('people.q=private'),
      new URLSearchParams('q=events&people.eventId=event-a'),
    );
    expect(result.has('people.eventId')).toBe(false);
    expect(result.get('people.q')).toBe('private');
  });

  it('does not promote unknown or nested query values into People API parameters', () => {
    const result = readWorkspacePeopleParams(new URLSearchParams('people.userId=other&people.people.q=secret&people.=empty&people.q=valid'));
    expect(result.toString()).toBe('q=valid');
  });
});
