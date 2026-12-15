'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { reportGuestActivity } from '@/lib/guest-preview/discovery';
import SaveButton from '../../components/SaveButton';
import styles from '../../components/EventActions.module.css';
import type { RegistrationStatus } from '@/lib/events/registration';
import { registrationUrl, usableLink } from '@/lib/events/placeholder';
import type { EventDetail } from '@/lib/events/serialize';

/**
 * The interactive island on an otherwise server-rendered event page.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * WHY THE PAGE HAD TO STOP BEING A CLIENT COMPONENT, and why this file is what is left.
 *
 * `/events/[id]` was `'use client'` and fetched itself in a `useEffect`. Next supports
 * `generateMetadata` ONLY in Server Components, so the page could not emit a title, a description,
 * an OG card or JSON-LD — and the crawlers that matter here (WhatsApp, LinkedIn, Slack, Twitter)
 * execute no JavaScript, so nothing the effect produced was ever visible to them. Sharing an event
 * link produced a bare URL with no preview at all.
 *
 * Converting the page is therefore not a refactor for its own sake: it is the only way the metadata
 * exists. Everything that does not need a browser moved to the server, which is all of the content.
 * What genuinely needs a client is small and lives here:
 *
 *   · `navigator.share` / `navigator.clipboard` — browser APIs, plus the "Link copied" state.
 *   · `SaveButton` — its own client component; it reads the session and POSTs to the tracker.
 *
 * NOT HERE, DELIBERATELY: the related-events fetch. The page reads "similar events" from Mongo in
 * the same request, with `visibilityClause` applied — a client fetch would add a round trip on every
 * page view to obtain data the server already had in hand, and would leave the section empty for
 * the crawler that is the whole point of this change.
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * TWO VARIANTS, ONE COMPONENT, and that is the point rather than a convenience.
 *
 * `rail` is the desktop block inside the facts section. `bar` is the mobile sticky bar. They share
 * the share/clipboard logic, the fallback chain and the "Link copied" state — a second component
 * would be a second implementation of `navigator.share`'s fallback, which is exactly how `Chip` and
 * `Button` ended up with two different className merges that were both wrong.
 *
 * `bar` carries Register AND Save, deliberately. Register alone is what every ticketing site's
 * sticky bar carries; Save is the action that starts THIS product's loop — decide by whether you
 * will leave with contacts, then track who you met. It is also the only action here that the event's
 * own site cannot offer.
 *
 * The calendar and share controls stay OFF the bar. Three tap targets in a 390px band leaves each
 * one narrow, and the rule that matters is at most one primary target per row.
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 */
export default function EventActions({
  event,
  variant = 'rail',
  isPast = false,
  status,
}: {
  event: EventDetail;
  variant?: 'rail' | 'bar';
  /** Decided on the SERVER — see the note above the component. Never recomputed here. */
  isPast?: boolean;
  status: RegistrationStatus;
}) {
  const [copied, setCopied] = useState(false);
  const { status: sessionStatus } = useSession();
  function countRegistrationClick() {
    if (sessionStatus === 'unauthenticated') reportGuestActivity('registrationClicks');
  }
  const [manualUrl, setManualUrl] = useState('');
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2400);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function share() {
    const url = window.location.href;
    const title = event.title || 'Event on PulseBLR';
    setManualUrl('');
    // Prefer the native share sheet on mobile; fall back to the clipboard, which is
    // the only thing that works reliably on desktop browsers.
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setManualUrl(url);
    }
  }

  /*
   * WHERE REGISTER GOES, OR THAT IT GOES NOWHERE.
   *
   * This was `event.applyLink || event.sourceUrl`. A hand-added event with no link stores the
   * placeholder `https://pulseblr.local/manual` in `sourceUrl` (the schema requires one), so the
   * button pointed at a host that cannot exist — a dead Register on exactly the events whose author
   * is most likely to be looking. `registrationUrl` skips the placeholder and anything not http(s).
   * `null` renders a sentence, never a disabled button: a greyed-out Register reads as an offer that
   * failed — the same reason the ended state is a sentence.
   */
  const registerHref = registrationUrl(event);
  const sourceHref = usableLink(event.sourceUrl) ?? usableLink(event.applyLink);
  const saved = Boolean(event.tracked);
  let registration;
  if (isPast || status || !registerHref) {
    const noLink = event.isOwner ? 'No registration link yet. Add one with Edit.' : 'No registration link has been added.';
    registration = (
      <div className={styles.statusLine}>
        <span>{isPast ? 'This event has ended' : status || noLink}</span>
        {!isPast && status && sourceHref && (
          <a href={sourceHref} target="_blank" rel="noopener noreferrer">View source</a>
        )}
      </div>
    );
  } else {
    registration = (
      <a href={registerHref} target="_blank" rel="noopener noreferrer"
        onClick={countRegistrationClick}
        onAuxClick={click => { if (click.button === 1) countRegistrationClick(); }}
        className={`pressable ${styles.control} ${styles.primary}`}>
        <span>Register</span>
        <span aria-hidden="true" className={`material-symbols-outlined ${styles.glyph}`}>arrow_outward</span>
      </a>
    );
  }

  const actions = (
    <div className="grid grid-cols-2 items-stretch gap-2">
      {registration}
      <SaveButton eventId={event._id} variant="full" initiallySaved={saved} />
    </div>
  );

  if (variant === 'bar') {
    return (
      <div
        className="sticky-bar fixed inset-x-0 bottom-[var(--bottomnav-h)] md:bottom-0 z-40 lg:hidden px-[var(--s-4)] pt-[var(--s-3)]"
        style={{ paddingBottom: 'max(var(--s-3), env(safe-area-inset-bottom))' }}
      >
        {actions}
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      <div className="hidden lg:block">{actions}</div>
      <div className="flex gap-2">
        <a href={`/api/events/${event._id}/ics`} className={`pressable ${styles.control} ${styles.utility}`}>
          <span aria-hidden="true" className={`material-symbols-outlined ${styles.glyph}`}>event_available</span>
          <span>Add to calendar</span>
        </a>
        <button type="button" onClick={share} aria-label="Share event" className={`pressable ${styles.control} ${styles.utility}`}>
          <span aria-hidden="true" className={`material-symbols-outlined ${styles.glyph}`}>{copied ? 'check' : 'ios_share'}</span>
          <span>{copied ? 'Link copied' : 'Share'}</span>
        </button>
      </div>
      <span className="sr-only" role="status">{copied ? 'Event link copied' : ''}</span>
      {manualUrl && (
        <label className="grid gap-1 text-[13px] font-semibold text-[var(--ink)]">
          Copy event link
          <input readOnly value={manualUrl} onFocus={event => event.currentTarget.select()}
            className="r-touch min-h-11 w-full border border-[var(--rule)] bg-[var(--surface)] px-3 font-normal" />
        </label>
      )}
    </div>
  );
}
