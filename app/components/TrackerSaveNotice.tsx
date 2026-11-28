'use client';

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useEffect, useState } from 'react';

export const TRACKER_SAVED_EVENT = 'pulseblr:tracker-saved';
export function announceTrackerSave(owner: string, eventId: string) {
  window.dispatchEvent(new CustomEvent(TRACKER_SAVED_EVENT, { detail: { owner, eventId } }));
}

export default function TrackerSaveNotice() {
  const { data: session } = useSession();
  const owner = session?.user?.id;
  return <NoticeForOwner key={owner || ''} owner={owner} />;
}

function NoticeForOwner({ owner }: { owner?: string }) {
  const [shownFor, setShownFor] = useState<string | null>(null);
  useEffect(() => {
    let timer: number | undefined;
    const onSaved = (event: Event) => {
      if (!owner || (event as CustomEvent).detail?.owner !== owner) return;
      window.clearTimeout(timer);
      setShownFor(owner);
      timer = window.setTimeout(() => setShownFor(null), 5500);
    };
    window.addEventListener(TRACKER_SAVED_EVENT, onSaved);
    return () => { window.clearTimeout(timer); window.removeEventListener(TRACKER_SAVED_EVENT, onSaved); };
  }, [owner]);

  return (
    <div role="status" aria-live="polite" aria-atomic="true" className="pointer-events-none fixed inset-x-4 bottom-[calc(var(--bottomnav-h,64px)+1rem)] z-[70] mx-auto w-fit">
      {owner && shownFor === owner && <div className="pointer-events-auto flex items-center gap-4 r-touch border border-[var(--rule)] bg-[var(--surface)] px-4 shadow-md">
        <span className="text-sm font-semibold text-[var(--ink)]">Saved to Tracker</span>
        <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--accent)]" href="/tracker">Open Tracker</Link>
      </div>}
    </div>
  );
}
