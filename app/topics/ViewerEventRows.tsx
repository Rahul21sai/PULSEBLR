'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';

import type { FeedEvent } from '@/lib/event-types';
import { trackedEventIds } from '@/lib/tracker/entry-view';

import EventRow from '../components/EventRow';
import EventGridCard from '../components/EventGridCard';
import { signedInAccount } from '../components/OutboxOwner';

const NOTHING_SAVED: ReadonlySet<string> = new Set();

/** Public listings are identical for every reader. Fill their Save buttons only when a
 * member session resolves, and discard the previous account's saved state on switch. */
export default function ViewerEventRows({
  events,
  showDate = false,
  grid = false,
}: {
  events: FeedEvent[];
  /** Include the event date in lists without day headings. */
  showDate?: boolean;
  grid?: boolean;
}) {
  const { data: session, status } = useSession();
  const viewerId = signedInAccount(status, session?.user?.id);
  const hasRows = events.length > 0;
  const [saved, setSaved] = useState<{ viewerId: string; ids: ReadonlySet<string> } | null>(null);

  useEffect(() => {
    if (!viewerId || !hasRows) return;
    const controller = new AbortController();
    fetch('/api/tracker', { signal: controller.signal })
      .then(res => (res.ok ? res.json() : null))
      .then((data: { entries?: unknown } | null) => {
        if (data) setSaved({ viewerId, ids: trackedEventIds(data.entries) });
      })
      .catch(() => {
        // Offline, aborted, or a body that was not JSON: the rows stay as rendered. See above.
      });
    return () => controller.abort();
  }, [viewerId, hasRows]);

  const ids = saved && saved.viewerId === viewerId ? saved.ids : NOTHING_SAVED;

  return (
    <>
      {events.map(event => {
        const displayed = ids.has(event._id) ? { ...event, tracked: true } : event;
        return grid ? (
          <EventGridCard key={event._id} event={displayed} />
        ) : (
          <EventRow key={event._id} event={displayed} showDate={showDate} />
        );
      })}
    </>
  );
}
