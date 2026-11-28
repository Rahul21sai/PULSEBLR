'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import type { FeedEvent } from '@/lib/event-types';
import WorkspaceCapture from './WorkspaceCapture';
import { peopleForEventPath } from '@/lib/people/workspace-context';

export default function WorkspaceEvent({ event, returnTo, children }: {
  event: FeedEvent; returnTo: string; children: ReactNode;
}) {
  return <div className="workspace-event" data-workspace-event={event._id}>
    {children}
    <div className="workspace-event-actions">
      <Link href={peopleForEventPath(event._id)} className="pressable inline-flex min-h-11 items-center r-touch border border-[var(--rule)] px-3 text-[12px] font-semibold text-[var(--accent)]">People here</Link>
      <WorkspaceCapture eventContext={{ id: event._id, title: event.title }} returnTo={returnTo} label="Scan here" tone="quiet" className="min-h-11 text-[12px]" />
    </div>
    <details className="workspace-event-detail">
      <summary className="flex min-h-11 cursor-pointer items-center text-[12px] text-[var(--ink-2)]">Event details</summary>
      <p className="ty-meta whitespace-pre-line">{event.description?.replace(/<[^>]*>/g, '').slice(0, 420) || 'Open the full event for its details and registration link.'}</p>
      <Link className="mt-2 inline-flex min-h-11 items-center text-[12px] font-semibold text-[var(--accent)] underline" href={`/events/${event._id}`}>Open full event</Link>
    </details>
  </div>;
}
