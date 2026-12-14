'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useEffect, useRef, useState } from 'react';
import { currentPageTarget, LOGIN_PATH, loginHref } from '@/lib/auth-callback-url';
import { beginSave, saveToTracker, unsaveFromTracker } from '@/lib/tracker/save-intent';
import { announceTrackerRemoval, announceTrackerSave, TRACKER_REMOVED_EVENT, TRACKER_SAVED_EVENT } from './TrackerSaveNotice';
import styles from './EventActions.module.css';

type State = 'idle' | 'saving' | 'saved' | 'unauthorized' | 'error'
  | 'removing' | 'removed' | 'remove-error' | 'remove-unauthorized' | 'manage-tracker';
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
  const saved = state === 'saved' || state === 'removing' || state === 'remove-error'
    || state === 'remove-unauthorized' || state === 'manage-tracker'
    || (owner !== null && initiallySaved && state === 'idle');

  // The same event can appear in the curated shelf and feed, or both detail layouts.
  useEffect(() => {
    if (!owner) return;
    function onTrackerChange(event: Event) {
      const detail = (event as CustomEvent).detail;
      if (detail?.owner === owner && detail.eventId === eventId) {
        setState(event.type === TRACKER_SAVED_EVENT ? 'saved' : 'removed');
      }
    }
    window.addEventListener(TRACKER_SAVED_EVENT, onTrackerChange);
    window.addEventListener(TRACKER_REMOVED_EVENT, onTrackerChange);
    return () => {
      window.removeEventListener(TRACKER_SAVED_EVENT, onTrackerChange);
      window.removeEventListener(TRACKER_REMOVED_EVENT, onTrackerChange);
    };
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

  async function toggle(event: React.MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (busy.current || sessionLoading) return;
    if (!owner) { goToLogin(); return; }

    busy.current = true;
    setState(saved ? 'removing' : 'saving');
    try {
      if (saved) {
        const outcome = await unsaveFromTracker(eventId, owner);
        if (outcome === 'manage-tracker') { setState('manage-tracker'); return; }
        if (outcome === 'unauthorized' || outcome === 'changed-account') {
          setSignInHref(loginHref(currentPageTarget(window.location) + window.location.hash));
          setState('remove-unauthorized');
          return;
        }
        if (outcome !== 'removed') { setState('remove-error'); return; }
        setState('removed');
        announceTrackerRemoval(owner, eventId);
        if (window.location.pathname.startsWith('/events/')) router.refresh();
        return;
      }
      const outcome = await saveToTracker(eventId, owner);
      if (outcome === 'unauthorized') { goToLogin(); return; }
      if (outcome !== 'saved') { setState('error'); return; }
      setState('saved');
      announceTrackerSave(owner, eventId);
      if (window.location.pathname.startsWith('/events/')) router.refresh();
      onSaved?.();
    } catch {
      setState(saved ? 'remove-error' : 'error');
    } finally {
      busy.current = false;
    }
  }

  if (state === 'manage-tracker') {
    const hint = 'This event has Tracker details. Open Tracker to manage them.';
    return (
      <Link href="/tracker" onClick={event => event.stopPropagation()}
        title={hint} aria-label="Open Tracker to manage saved details"
        className={`pressable ${styles.control} ${styles.signIn} ${variant === 'icon' ? styles.iconOnly : styles.labelled}`}>
        <span aria-hidden="true" className={`material-symbols-outlined ${styles.glyph}`}>bookmark</span>
        {variant === 'full' && <span>Open Tracker</span>}
      </Link>
    );
  }

  if (state === 'unauthorized' || state === 'remove-unauthorized') {
    return (
      <Link
        href={signInHref}
        onClick={event => event.stopPropagation()}
        className={`pressable ${styles.control} ${styles.signIn} ${variant === 'icon' ? styles.iconOnly : styles.labelled}`}
      >
        <span aria-hidden="true" className={`material-symbols-outlined ${styles.glyph}`}>bookmark</span>
        <span className={variant === 'icon' ? 'sr-only' : undefined}>
          {state === 'remove-unauthorized' ? 'Sign in, then retry removal' : 'Sign in, then tap Save'}
        </span>
      </Link>
    );
  }

  const changing = state === 'saving' || state === 'removing';
  const retry = state === 'error' || state === 'remove-error';
  // Preview the user's next state on this control alone. Only confirmed writes announce a
  // change to other views, and a refused removal restores the original bookmark.
  const pressed = owner !== null && (state === 'saving' || (saved && state !== 'removing'));
  const text = retry ? 'Try again' : pressed ? 'Unsave' : 'Save';
  const label = state === 'remove-error' ? 'Could not remove bookmark. Try again'
    : state === 'error' ? 'Could not save to Tracker. Try again'
    : state === 'removing' ? 'Removing…' : state === 'saving' ? 'Saving…'
    : saved ? 'Unsave bookmark' : 'Save to Tracker';
  return (
    <button
      type="button"
      onClick={toggle}
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      aria-busy={changing || undefined}
      aria-disabled={changing || undefined}
      disabled={sessionLoading}
      data-retry={retry || undefined}
      className={`pressable ${styles.control} ${styles.save} ${variant === 'icon' ? styles.iconOnly : styles.labelled}`}
    >
      <span aria-hidden="true" className={styles.bookmark}>
        <span className={`material-symbols-outlined ${styles.glyph}`}>{retry ? 'refresh' : 'bookmark'}</span>
        {!retry && <span className={`material-symbols-outlined ${styles.glyph}`}>check</span>}
      </span>
      {variant === 'full' && <span>{text}</span>}
    </button>
  );
}
