import { COMMUNITY_CALENDARS, COMMUNITY_MEETUP_GROUPS } from '@/lib/scrapers/community-calendars';

// Match the communities-only workflow, including groups fetched by the Meetup adapter.
export const communitySources = [
  ...COMMUNITY_CALENDARS,
  ...COMMUNITY_MEETUP_GROUPS.map(slug => ({
    label: slug.replace(/-/g, ' '),
    url: `https://www.meetup.com/${slug}/`,
  })),
];

// The pipeline loads these two kinds directly from Source. Other URLs need
// a matching adapter, so don't imply that registration alone will fetch them.
export function calendarFromUrl(input: string) {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return null;
  const host = url.hostname.replace(/^www\./, '');
  if (host === 'meetup.com') {
    const handle = /^\/([a-z0-9][a-z0-9-]{2,60})(?:\/events(?:\/\d+|\/ical)?)?\/?$/i.exec(url.pathname)?.[1].toLowerCase();
    if (!handle || ['find', 'topics', 'cities', 'members', 'help', 'blog', 'home', 'events'].includes(handle)) return null;
    return { type: 'ical', kind: 'meetup-group', handle, url: `https://www.meetup.com/${handle}/` };
  }
  if (host === 'luma.com' || host === 'lu.ma') {
    const handle = /^\/calendar\/(cal-[a-zA-Z0-9_-]+)\/?$/.exec(url.pathname)?.[1];
    if (handle) return { type: 'api', kind: 'luma-calendar', handle, url: `https://luma.com/calendar/${handle}` };
  }
  return null;
}
