'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { useSession } from 'next-auth/react';
import { currentPageTarget, loginHref } from '@/lib/auth-callback-url';
import CalendarFeedControls from './CalendarFeedControls';
import Sheet from './Sheet';
import { Button, ButtonLink } from './ui';

const SYNC_HASH = '#calendar-sync';

export default function CalendarSyncButton({
  returnTo = '/calendar',
  className,
}: {
  returnTo?: string;
  className?: string;
}) {
  const { data: session, status } = useSession();
  const [open, setOpen] = useState(false);
  const [callback, setCallback] = useState(returnTo);
  const id = useId();

  useEffect(() => {
    // Restore the original task after a guest signs in.
    function restore() {
      if (window.location.hash === SYNC_HASH) {
        setCallback(currentPageTarget(window.location, returnTo));
        setOpen(true);
      }
    }
    restore();
    window.addEventListener('hashchange', restore);
    return () => window.removeEventListener('hashchange', restore);
  }, [returnTo]);

  const close = useCallback(() => {
    setOpen(false);
    if (window.location.hash === SYNC_HASH) {
      history.replaceState(history.state, '', window.location.pathname + window.location.search);
    }
  }, []);

  return (
    <>
      <Button
        tone="secondary" size="sm" icon="event_available" className={className}
        aria-haspopup="dialog" aria-controls={open ? id : undefined} aria-expanded={open}
        onClick={() => { setCallback(currentPageTarget(window.location, returnTo)); setOpen(true); }}
      >
        Sync calendar
      </Button>
      <Sheet open={open} onClose={close} id={id} labelledBy={id + '-title'} title="Sync your saved events">
        {status === 'loading' ? (
          <p role="status" className="text-sm text-[var(--ink-2)]">Checking your account…</p>
        ) : session?.user?.id ? (
          <CalendarFeedControls key={session.user.id} ownerId={session.user.id} />
        ) : (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-[var(--ink-2)]">
              Sign in to subscribe to your saved PulseBLR events in Google Calendar, Outlook or Apple Calendar.
            </p>
            <ButtonLink href={loginHref(callback + SYNC_HASH)}>Sign in to sync</ButtonLink>
          </div>
        )}
      </Sheet>
    </>
  );
}
