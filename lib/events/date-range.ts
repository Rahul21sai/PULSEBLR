/** Check absolute instants. The scraper's 30-day limit does not apply to manually entered events. */
export function orderedEnd(start: Date | string, end?: Date | string | null): boolean {
  return !!end && +new Date(end) >= +new Date(start);
}

const MAX_SCRAPED_SPAN = 30 * 86_400_000;
export const MAX_FUTURE_START_DAYS = 550;

export function scrapedEnd(start: Date, end?: Date | null): Date | undefined {
  if (!end || !orderedEnd(start, end) || +end - +start > MAX_SCRAPED_SPAN) return undefined;
  return end;
}
