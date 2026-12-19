import { isDateOnlyStart } from '@/lib/scrapers/core/event-match';

export const TIME_TBA = 'Time TBA';

/** All-day imports store the inclusive IST date through its last millisecond. */
export function endTimeKnown(end: string | Date): boolean {
  const instant = +new Date(end);
  return Number.isFinite(instant) && (instant + 1 + 330 * 60_000) % 86_400_000 !== 0;
}

/** Old rows fall back to the developers.events midnight convention. Other clocks stay exact until a source confirms date-only input. */
export function startTimeKnown(event: {
  source?: string | null;
  startDateTime: string | Date;
  dateOnlyStart?: boolean;
}): boolean {
  return !isDateOnlyStart(event.source ?? undefined, new Date(event.startDateTime), event.dateOnlyStart);
}
