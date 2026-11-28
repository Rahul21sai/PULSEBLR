import { isDateOnlyStart } from '@/lib/scrapers/core/event-match';

export const TIME_TBA = 'Time TBA';

/** Old rows fall back to the developers.events midnight convention. Other clocks stay exact until a source confirms date-only input. */
export function startTimeKnown(event: {
  source?: string | null;
  startDateTime: string | Date;
  dateOnlyStart?: boolean;
}): boolean {
  return !isDateOnlyStart(event.source ?? undefined, new Date(event.startDateTime), event.dateOnlyStart);
}
