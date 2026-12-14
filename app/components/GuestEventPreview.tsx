'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { FeedEvent } from '@/lib/event-types';
import { startTimeKnown, TIME_TBA } from '@/lib/events/time-known';
import { failureLead, fetchJson, toRemote, type Remote } from '@/lib/fetch-result';
import { dayKeyIST, dayLabelIST, isHappeningNow, timeIST } from '@/lib/format';
import AppShell from './AppShell';
import DirectoryGoogleButton from './DirectoryGoogleButton';
import EventCover from './EventCover';
import { EventFactsLine } from './EventRow';
import SaveButton from './SaveButton';
import { Skeleton } from './ui';
import styles from './GuestEventPreview.module.css';

type Preview = { events: FeedEvent[]; total: number };

function PreviewCard({ event }: { event: FeedEvent }) {
  const href = `/events/${event._id}`;
  const timeKnown = startTimeKnown(event);
  const live = timeKnown && isHappeningNow(event.startDateTime, event.endDateTime);

  return (
    <article className={styles.card}>
      <Link href={href} tabIndex={-1} aria-hidden="true" className={styles.art}>
        <EventCover src={event.imageUrl} title={event.title} category={event.category?.[0]}
          date={event.startDateTime} className="h-full w-full" />
      </Link>
      <div className={styles.details}>
        <time className={styles.when} dateTime={timeKnown ? event.startDateTime : dayKeyIST(event.startDateTime)}>
          {live && <strong className="text-[var(--live)]">Happening now · </strong>}
          {dayLabelIST(event.startDateTime)} · {timeKnown ? `${timeIST(event.startDateTime)} IST` : TIME_TBA}
        </time>
        <h2 className={styles.eventTitle}><Link href={href}>{event.title}</Link></h2>
      </div>
      <div className={styles.facts}>
        <EventFactsLine event={event} showVenue />
        <SaveButton eventId={event._id} variant="full" />
      </div>
    </article>
  );
}

export default function GuestEventPreview() {
  const [preview, setPreview] = useState<Remote<Preview>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const result = await fetchJson<Preview>('/api/events/preview', { signal: controller.signal });
      const next = toRemote(result, data => {
        if (!Array.isArray(data.events) || !Number.isSafeInteger(data.total) || data.total < data.events.length) return;
        return { events: data.events.slice(0, 2), total: data.total };
      });
      if (!controller.signal.aborted && next) setPreview(next);
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  const result = preview.status === 'ready' ? preview.data : null;
  const picks = result?.events.length;
  const moreEvents = result && result.total > result.events.length;

  return (
    <AppShell title="Events">
      <div className={styles.page}>
        <header className={styles.intro}>
          <h1>Bengaluru tech events</h1>
          <p>{picks === 2 ? 'Preview two events from the city’s tech calendar.'
            : picks === 1 ? 'Preview an event from the city’s tech calendar.'
            : 'Find local meetups, workshops and conferences.'}</p>
        </header>

        <section className={styles.invite} aria-labelledby="directory-invite">
          <div>
            <h2 id="directory-invite">{moreEvents
              ? `Explore all ${result.total.toLocaleString('en-IN')} events`
              : 'Your event calendar starts here'}</h2>
            <p>Sign in to see the full calendar, save events and remember who you met.</p>
          </div>
          <div className={styles.action}><DirectoryGoogleButton source="home" /></div>
        </section>

        {preview.status === 'loading' && (
          <div className={styles.grid} role="status">
            <span className="sr-only">Loading featured events</span>
            <Skeleton className="h-44 rounded-xl" />
            <Skeleton className="hidden h-44 rounded-xl md:block" />
          </div>
        )}
        {preview.status === 'failed' && (
          <div className={styles.notice} role="status">
            <div><strong>Couldn’t load featured events.</strong><p>{failureLead(preview.failure)}</p></div>
            <button type="button" className={styles.retry} onClick={() => {
              setPreview({ status: 'loading' });
              setAttempt(n => n + 1);
            }}>Try again</button>
          </div>
        )}
        {result && (picks ? (
          <section className={styles.grid} aria-label="Featured events">
            {result.events.map(event => <PreviewCard key={event._id} event={event} />)}
          </section>
        ) : (
          <div className={styles.notice} role="status">
            <div><strong>No upcoming tech events listed right now.</strong><p>Check back for new listings.</p></div>
          </div>
        ))}

        <div className="mt-2 flex flex-wrap gap-x-5">
          <Link href="/companies" className="inline-flex min-h-11 items-center gap-2 text-[13px] font-semibold text-[var(--accent)] hover:underline">
            <span aria-hidden="true" className="material-symbols-outlined text-[18px]">domain</span>
            Browse companies
          </Link>
          <Link href="/digest" className="inline-flex min-h-11 items-center gap-2 text-[13px] font-semibold text-[var(--accent)] hover:underline">
            <span aria-hidden="true" className="material-symbols-outlined text-[18px]">mail</span>
            Read the event digest
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
