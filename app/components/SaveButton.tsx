'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useEffect, useRef, useState } from 'react';
import { currentPageTarget, LOGIN_PATH, loginHref } from '@/lib/auth-callback-url';
import { beginSave, saveToTracker } from '@/lib/tracker/save-intent';
import { announceTrackerSave, TRACKER_SAVED_EVENT } from './TrackerSaveNotice';
import styles from './EventActions.module.css';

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
        onClick={event => event.stopPropagation()}
        className={`pressable ${styles.control} ${styles.signIn}`}
      >
        Sign in, then tap Save
      </Link>
    );
  }

  const saving = state === 'saving';
  const retry = state === 'error';
  const text = saved ? 'Saved' : saving ? 'Saving…' : retry ? 'Try again' : 'Save';
  const label = saved ? 'Saved to Tracker' : state === 'idle' ? 'Save to Tracker' : text;
  const icon = saved ? 'check' : saving ? 'more_horiz' : retry ? 'refresh' : 'bookmark';
  return (
    <button
      type="button"
      onClick={save}
      title={label}
      aria-label={label}
      aria-pressed={saved}
      aria-disabled={saved || undefined}
      aria-busy={saving || undefined}
      disabled={sessionLoading || saving}
      data-retry={retry || undefined}
      className={`pressable ${styles.control} ${styles.save} ${variant === 'icon' ? styles.iconOnly : styles.labelled}`}
    >
      <span aria-hidden="true" className={`material-symbols-outlined ${styles.glyph}`}>{icon}</span>
      {variant === 'full' && <span>{text}</span>}
    </button>
  );
}
