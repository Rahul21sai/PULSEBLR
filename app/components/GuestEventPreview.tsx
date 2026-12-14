'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { FeedEvent } from '@/lib/event-types';
import { failureLead, fetchJson, toRemote, type Remote } from '@/lib/fetch-result';
import InstallPrompt from './InstallPrompt';
import AppShell from './AppShell';
import DirectoryGoogleButton from './DirectoryGoogleButton';
import FeaturedPicks from './shelves/FeaturedPicks';
import { Skeleton } from './ui';
import styles from './GuestEventPreview.module.css';

type Preview = { events: FeedEvent[]; total: number };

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
        </header>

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
          <FeaturedPicks events={result.events} title="Featured in Bengaluru" />
        ) : (
          <div className={styles.notice} role="status">
            <div><strong>No upcoming tech events listed right now.</strong><p>Check back for new listings.</p></div>
          </div>
        ))}

        <section className={styles.invite} aria-labelledby="directory-invite">
          <div>
            <h2 id="directory-invite">{moreEvents
              ? `Explore all ${result.total.toLocaleString('en-IN')} events`
              : 'Your event calendar starts here'}</h2>
            <p>Sign in to filter the full calendar, save events and remember who you met.</p>
          </div>
          <div className={styles.action}><DirectoryGoogleButton source="home" /></div>
        </section>
        <div className="mt-2 flex flex-wrap gap-x-5">
          <InstallPrompt inline />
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
