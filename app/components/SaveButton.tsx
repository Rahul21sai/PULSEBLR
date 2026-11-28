'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useEffect, useRef, useState } from 'react';
import { currentPageTarget, LOGIN_PATH, loginHref } from '@/lib/auth-callback-url';
import { beginSave, saveToTracker } from '@/lib/tracker/save-intent';
import { announceTrackerSave, TRACKER_SAVED_EVENT } from './TrackerSaveNotice';

type State = 'idle' | 'saving' | 'saved' | 'unauthorized' | 'error';
interface Props {
  eventId: string;
  initiallySaved?: boolean;
  variant?: 'icon' | 'full';
  onSaved?: () => void;
}

export default function SaveButton(props: Props) {
  const { data: session, status } = useSession();
  const owner = session?.user?.id ?? null;
  return <SaveControl key={JSON.stringify([props.eventId, owner])}
    {...props} owner={owner} sessionLoading={status === 'loading'} />;
}

function SaveControl({
  eventId, initiallySaved = false, variant = 'icon', onSaved, owner, sessionLoading,
}: Props & { owner: string | null; sessionLoading: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<State>('idle');
  const [signInHref, setSignInHref] = useState(LOGIN_PATH);
  const busy = useRef(false);
  const saved = state === 'saved' || (owner !== null && initiallySaved && state === 'idle');

  // The same event can appear in the curated shelf and feed, or both detail layouts.
  useEffect(() => {
    if (!owner) return;
    function onSave(event: Event) {
      const detail = (event as CustomEvent).detail;
      if (detail?.owner === owner && detail.eventId === eventId) setState('saved');
    }
    window.addEventListener(TRACKER_SAVED_EVENT, onSave);
    return () => window.removeEventListener(TRACKER_SAVED_EVENT, onSave);
  }, [eventId, owner]);

  function goToLogin() {
    const target = currentPageTarget(window.location) + window.location.hash;
    try {
      const href = beginSave(eventId, target, owner);
      busy.current = true;
      setState('saving');
      router.push(href);
    } catch {
      // A browser that disables tab storage can still sign in and save manually.
      busy.current = false;
      setSignInHref(loginHref(target));
      setState('unauthorized');
    }
  }

  async function save(event: React.MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (saved || busy.current || sessionLoading) return;
    if (!owner) { goToLogin(); return; }

    busy.current = true;
    setState('saving');
    try {
      const outcome = await saveToTracker(eventId, owner);
      if (outcome === 'unauthorized') { goToLogin(); return; }
      if (outcome !== 'saved') { setState('error'); return; }
      setState('saved');
      announceTrackerSave(owner, eventId);
      if (window.location.pathname.startsWith('/events/')) router.refresh();
      onSaved?.();
    } catch {
      setState('error');
    } finally {
      busy.current = false;
    }
  }

  if (state === 'unauthorized') {
    return (
      <Link
        href={signInHref}
        onClick={e => e.stopPropagation()}
        className={
          variant === 'full'
            ? 'r-touch flex-1 min-h-11 flex items-center justify-center text-center bg-[var(--accent)] text-[var(--accent-ink)] text-[13.5px] font-semibold py-3 transition-colors'
            : "relative shrink-0 h-9 px-3 r-touch border border-[var(--rule)] bg-[var(--surface)] text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--paper)] transition-colors after:absolute after:-inset-1 after:content-['']"
        }
      >
        Sign in, then tap Save
      </Link>
    );
  }

  const label = saved
    ? 'Saved to Tracker'
    : state === 'saving'
      ? 'Saving…'
      : state === 'error'
        ? 'Try again'
        : 'Save to Tracker';

  if (variant === 'full') {
    return (
      <button
        type="button"
        onClick={save}
        aria-label={label}
        disabled={sessionLoading || state === 'saving'}
        aria-pressed={saved}
        /* EVERY STATE CARRIES AN EDGE. The default used to be `bg-[var(--paper)]` on a --paper
           page — paper on paper, a word with no button around it. A hairline ring is what separates
           a surface in this design, so the resting state is `--surface` inside a `--rule` ring and
           the saved state is the accent's own ring, which reads as "on" without a tint. */
        className={`r-touch flex-1 min-h-11 text-[13.5px] font-semibold py-3 transition-colors ${
          saved
            ? 'bg-[var(--surface)] text-[var(--accent)] shadow-[inset_0_0_0_1px_var(--accent)]'
            : state === 'error'
              ? 'bg-[var(--surface)] text-[var(--live)] shadow-[inset_0_0_0_1px_var(--live)]'
              : 'bg-[var(--surface)] text-[var(--ink)] shadow-[inset_0_0_0_1px_var(--rule)] hover:bg-[var(--paper)]'
        }`}
      >
        {saved ? 'Saved' : state === 'saving' ? 'Saving…' : state === 'error' ? 'Try again' : 'Save'}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={save}
      disabled={sessionLoading || state === 'saving'}
      title={label}
      aria-label={label}
      aria-pressed={saved}
      className={`relative shrink-0 w-9 h-9 r-touch border flex items-center justify-center transition-colors active:scale-90 after:absolute after:-inset-1 after:content-[''] ${
        saved
          ? 'border-[var(--accent)]/25 bg-[var(--accent)]/10 text-[var(--accent)]'
          : state === 'error'
            ? 'border-[var(--live)] bg-[var(--surface)] text-[var(--live)]'
            : 'border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--paper)]'
      }`}
    >
      <span aria-hidden="true"
        className="material-symbols-outlined text-[18px]"
        style={{ fontVariationSettings: `'FILL' ${saved ? 1 : 0}` }}
      >
        {state === 'error' ? 'refresh' : 'bookmark'}
      </span>
    </button>
  );
}
