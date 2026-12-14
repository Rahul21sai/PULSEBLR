'use client';

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useEffect, useState } from 'react';
import styles from './EventActions.module.css';

export const TRACKER_SAVED_EVENT = 'pulseblr:tracker-saved';
export const TRACKER_REMOVED_EVENT = 'pulseblr:tracker-removed';
export function announceTrackerSave(owner: string, eventId: string) {
  window.dispatchEvent(new CustomEvent(TRACKER_SAVED_EVENT, { detail: { owner, eventId } }));
}

export function announceTrackerRemoval(owner: string, eventId: string) {
  window.dispatchEvent(new CustomEvent(TRACKER_REMOVED_EVENT, { detail: { owner, eventId } }));
}

export default function TrackerSaveNotice() {
  const { data: session } = useSession();
  const owner = session?.user?.id;
  return <NoticeForOwner key={owner || ''} owner={owner} />;
}

function NoticeForOwner({ owner }: { owner?: string }) {
  const [notice, setNotice] = useState<'saved' | 'removed' | null>(null);
  useEffect(() => {
    let timer: number | undefined;
    const onChange = (event: Event) => {
      if (!owner || (event as CustomEvent).detail?.owner !== owner) return;
      window.clearTimeout(timer);
      setNotice(event.type === TRACKER_SAVED_EVENT ? 'saved' : 'removed');
      timer = window.setTimeout(() => setNotice(null), 2800);
    };
    window.addEventListener(TRACKER_SAVED_EVENT, onChange);
    window.addEventListener(TRACKER_REMOVED_EVENT, onChange);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(TRACKER_SAVED_EVENT, onChange);
      window.removeEventListener(TRACKER_REMOVED_EVENT, onChange);
    };
  }, [owner]);

  return (
    <div role="status" aria-live="polite" aria-atomic="true" className={`${styles.notice} pointer-events-none fixed inset-x-4 z-[70] mx-auto w-fit`}>
      {owner && notice && <div className="pointer-events-auto flex items-center gap-3 r-touch border border-[var(--rule)] bg-[var(--raised)] min-h-11 px-3 shadow-md">
        <span className="text-sm font-semibold text-[var(--ink)]">{notice === 'saved' ? 'Saved to Tracker' : 'Bookmark removed'}</span>
        {notice === 'saved' && <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--accent)]" href="/tracker">Open Tracker</Link>}
      </div>}
    </div>
  );
}
