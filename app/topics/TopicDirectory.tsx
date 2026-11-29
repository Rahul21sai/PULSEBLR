'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import DirectoryGoogleButton from '@/app/components/DirectoryGoogleButton';
import EventRow from '@/app/components/EventRow';
import { signedInAccount } from '@/app/components/OutboxOwner';
import { Button, ButtonLink, Skeleton } from '@/app/components/ui';
import type { FeedEvent } from '@/lib/event-types';

type Results = { events: FeedEvent[]; total: number };

export default function TopicDirectory({ kind, name }: { kind: 'category' | 'area'; name: string }) {
  const { status, data } = useSession();
  const viewer = signedInAccount(status, data?.user?.id);
  const filter = new URLSearchParams({ [kind]: name });
  const href = '/?' + filter;
  const url = '/api/events?' + filter + '&techOnly=true&publicOnly=true&sort=connections&limit=24';
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data: Results | null }>();
  const key = JSON.stringify([viewer, url, attempt]);
  useEffect(() => {
    if (!viewer) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(url, { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error();
        const body = await response.json();
        if (!Array.isArray(body.events) || !Number.isFinite(body.pagination?.total)) throw new Error();
        if (!controller.signal.aborted) setResult({ key, data: { events: body.events, total: body.pagination.total } });
      } catch {
        if (!controller.signal.aborted) setResult({ key, data: null });
      }
    }
    void load();
    return () => controller.abort();
  }, [key, url, viewer]);

  if (status !== 'loading' && !viewer) {
    return <div className="mt-3">
      <p className="ty-body mb-3">Sign in to browse these events and save your picks.</p>
      <DirectoryGoogleButton source="topic" />
    </div>;
  }
  if (!result || result.key !== key || !viewer) return <div role="status" aria-label="Loading events" className="mt-3"><Skeleton className="h-12 w-full" /></div>;
  if (!result.data) return <div className="mt-3" role="status">
    <p className="ty-body">These events couldn’t be loaded.</p>
    <Button tone="quiet" className="mt-2" onClick={() => setAttempt(value => value + 1)}>Try again</Button>
  </div>;
  const { events, total } = result.data;
  return <>
    {events.length ? <div className="mt-3 flex flex-col gap-2">{events.map(event => <EventRow key={event._id} event={event} showDate />)}</div>
      : <p className="ty-body mt-3">No upcoming events for this topic.</p>}
    {total > events.length && <ButtonLink className="mt-4" href={href}>See all {total} in the directory</ButtonLink>}
  </>;
}
