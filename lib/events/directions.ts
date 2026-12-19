import type { FeedEvent } from '../event-types';

type EventLocation = Pick<FeedEvent, 'format' | 'venue' | 'address' | 'area' | 'city'>;

// Listings sometimes put the city or an instruction to register in the venue field.
// A route to the city centre would look like a confirmed meeting point.
const UNCONFIRMED = /^(?:tba|tbd|n\/?a|unknown|online|virtual)$|\b(?:to be (?:announced|confirmed|decided|disclosed)|(?:after|upon) registration|register to see)\b/i;

function specificPlaces(event: Partial<EventLocation>) {
  const city = event.city?.trim() || 'Bengaluru';
  const area = event.area?.trim();
  const regions = new Set(['', 'bengaluru', 'bangalore', 'karnataka', 'india', city.toLowerCase(), area?.toLowerCase()]);
  return [event.venue, event.address].flatMap(value => {
    const part = value?.trim();
    if (!part || UNCONFIRMED.test(part)) return [];
    const segments = part.split(/[,·]/).map(segment => segment.trim().toLowerCase());
    return segments.some(segment => !regions.has(segment) && !UNCONFIRMED.test(segment)) ? [part] : [];
  });
}

/** A city, an area or a registration instruction alone isn't a confirmed venue. */
export function venuePending(event: Partial<EventLocation>) {
  return (event.format === 'offline' || event.format === 'hybrid') && specificPlaces(event).length === 0;
}

export function eventDirectionsUrl(event: EventLocation): string | null {
  if (event.format === 'online') return null;
  const places = specificPlaces(event);
  if (!places.length) return null;
  const city = event.city?.trim() || 'Bengaluru';
  const area = event.area?.trim();
  const destination = [...new Set([...places, area, city].filter(Boolean))].join(', ');
  return `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', destination })}`;
}
