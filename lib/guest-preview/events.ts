import type { FeedEvent } from '../event-types';
import { toFeedEvents } from '../events/serialize';
import { GUEST_PREVIEW_LIMIT } from './limits';

// Shared by the directory, weekly digest and public tools. Keep source, join and
// registration URLs out of both JSON responses and React's serialized page props.
export const PREVIEW_FIELDS = [
  '_id', 'title', 'source', 'organizer', 'category', 'format', 'hasFood', 'isFree',
  'price', 'priceMax', 'currency', 'soldOut', 'venue', 'area', 'city', 'imageUrl',
  'startDateTime', 'dateOnlyStart', 'endDateTime', 'registrationDeadline', 'attendeeCount', 'tier',
] as const satisfies readonly (keyof FeedEvent)[];

const fields = new Set<string>(PREVIEW_FIELDS);
export function toPreviewEvents(rows: readonly object[]) {
  return toFeedEvents(rows.slice(0, GUEST_PREVIEW_LIMIT).map(row =>
    Object.fromEntries(Object.entries(row).filter(([field]) => fields.has(field)))
  ));
}
