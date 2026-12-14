import { describe, expect, it } from 'vitest';
import { calendarFromUrl, communitySources } from '../app/admin/source-entry';
import { COMMUNITY_CALENDARS, COMMUNITY_MEETUP_GROUPS } from '../lib/scrapers/community-calendars';
import { validateNewSource } from '../lib/sources/admin-validate';

describe('Admin calendar registration', () => {
  it('lists the exact scope of a communities-only run once per calendar', () => {
    const urls = new Set(communitySources.map(source => source.url));
    expect(urls.size).toBe(COMMUNITY_CALENDARS.length + COMMUNITY_MEETUP_GROUPS.length);
    for (const slug of COMMUNITY_MEETUP_GROUPS) expect(urls.has(`https://www.meetup.com/${slug}/`)).toBe(true);
  });

  it('turns a shared Meetup edition into the group identity used by discovery', () => {
    const entry = calendarFromUrl('https://meetup.com/Dev-Group/events/123456789/?from=ref#top');
    expect(entry).toEqual({
      type: 'ical', kind: 'meetup-group', handle: 'dev-group', url: 'https://www.meetup.com/dev-group/',
    });
    expect(validateNewSource({ ...entry, name: 'Dev Group' }).issues).toEqual([]);
  });

  it('keeps the case of a Luma calendar ID and drops query parameters', () => {
    expect(calendarFromUrl('https://lu.ma/calendar/cal-Ab9Z?utm_source=feed')).toEqual({
      type: 'api', kind: 'luma-calendar', handle: 'cal-Ab9Z', url: 'https://luma.com/calendar/cal-Ab9Z',
    });
  });

  it.each(['', 'https://www.meetup.com/find/', 'https://meetup.com.example/dev-group/',
    'https://person@meetup.com/dev-group/', 'https://luma.com/user/example',
    'https://luma.com/abcd1234', 'https://example.org/calendar.ics', 'file:///calendar',
  ])('does not promise a dynamic calendar for %s', input => {
    expect(calendarFromUrl(input)).toBeNull();
  });
});
