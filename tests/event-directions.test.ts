import { describe, expect, it } from 'vitest';
import { eventDirectionsUrl } from '@/lib/events/directions';

describe('event directions', () => {
  it('passes the venue and postal address to Maps as one encoded destination', () => {
    const href = eventDirectionsUrl({
      format: 'hybrid', venue: 'Art & Code #2', address: '41 MG Road', area: 'Ashok Nagar',
    });
    const url = new URL(href!);
    expect(url.origin + url.pathname).toBe('https://www.google.com/maps/dir/');
    expect(url.searchParams.get('destination')).toBe('Art & Code #2, 41 MG Road, Ashok Nagar, Bengaluru');
  });

  it('uses a confirmed address even if the venue name is pending', () => {
    const result = eventDirectionsUrl({ format: 'offline', venue: 'Venue to be announced', address: '45 Church Street' });
    expect(new URL(result!).searchParams.get('destination')).toBe('45 Church Street, Bengaluru');
  });

  it.each([
    { format: 'online' as const, venue: 'Studio 4' },
    { format: 'offline' as const },
    { format: 'offline' as const, area: 'HSR Layout', venue: 'HSR Layout, Bengaluru' },
    { format: 'offline' as const, address: 'Bangalore, Karnataka, India' },
    { format: 'offline' as const, venue: 'TBD, Bengaluru' },
    { format: 'offline' as const, venue: 'Location shared after registration' },
  ])('omits the link without an offline destination', event => {
    expect(eventDirectionsUrl(event)).toBeNull();
  });
});
