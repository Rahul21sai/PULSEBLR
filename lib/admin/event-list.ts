import { buildEventFilter, MIN_SEARCH_CHARS, publicEventScope } from '@/lib/events/query';

export type EventScope = 'tech' | 'other' | 'all';
export const MANAGED_EVENTS_PAGE_SIZE = 20;
export const MAX_EVENT_SEARCH_LENGTH = 160;
export { MIN_SEARCH_CHARS };

/** Both list and count use the anonymous visibility scope even when the operator owns private events. */
export function managedEventFilter(scope: EventScope, q: string, eventId: string | null) {
  if (eventId) return { ...publicEventScope(null), _id: eventId };
  const filter = buildEventFilter({ q, techOnly: scope === 'tech', includeOngoing: true }, null);
  if (scope === 'other') filter.isTechEvent = { $ne: true };
  return filter;
}
