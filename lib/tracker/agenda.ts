import { dayKeyIST, hasEnded, isHappeningNow } from '../format';
import { ACTIVE_TRACKER_STATUSES } from './validate';

/** The event view returned by the tracker route, with public scheduling fields only. */
export interface TrackedEvent {
  _id: string;
  title: string;
  startDateTime: string;
  endDateTime?: string | null;
  timeTba?: boolean;
  venue?: string;
  area?: string;
  city?: string;
  format?: string;
  category?: string[];
  imageUrl?: string;
}

export interface AgendaRow {
  event: TrackedEvent;
  status: string;
  bookmarked?: boolean;
  live: boolean;
  day: string;
}

const activeStatuses: ReadonlySet<string> = new Set(ACTIVE_TRACKER_STATUSES);

export function trackerTiming(event: TrackedEvent, now: number) {
  const start = Date.parse(event.startDateTime);
  if (!Number.isFinite(start)) return 'undated';

  const end = event.endDateTime && Date.parse(event.endDateTime) >= start ? event.endDateTime : null;
  if (hasEnded(event.startDateTime, end, event.timeTba, now)) return 'past';
  if (!event.timeTba && end && isHappeningNow(event.startDateTime, end, now)) return 'live';
  return 'upcoming';
}

/** Date-only listings come after the timed appointments on their Bengaluru day. */
export function trackerAgenda(
  entries: ReadonlyArray<{ eventId: TrackedEvent | null; status: string; bookmarked?: boolean }>,
  now: number
): AgendaRow[] {
  const today = dayKeyIST(new Date(now));
  const rows = entries.flatMap(({ eventId: event, status, bookmarked }) => {
    if (!event || !activeStatuses.has(status)) return [];
    const timing = trackerTiming(event, now);
    if (timing === 'past' || timing === 'undated') return [];
    const startDay = dayKeyIST(event.startDateTime);
    const day = startDay < today ? today : startDay;
    return [{ event, status, bookmarked, live: timing === 'live', day }];
  });
  return rows.sort((a, b) =>
    Number(b.live) - Number(a.live) ||
    a.day.localeCompare(b.day) ||
    Number(Boolean(a.event.timeTba)) - Number(Boolean(b.event.timeTba)) ||
    Date.parse(a.event.startDateTime) - Date.parse(b.event.startDateTime) ||
    a.event.title.localeCompare(b.event.title) ||
    a.event._id.localeCompare(b.event._id)
  );
}
