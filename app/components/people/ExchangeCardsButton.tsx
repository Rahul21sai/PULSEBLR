'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { currentPageTarget, loginHref } from '@/lib/auth-callback-url';
import ExchangeConsent, { exchangeSettingsHref } from './ExchangeConsent';
import Sheet from '../Sheet';
import QrCode from '../QrCode';
import { Button, ButtonLink } from '../ui';

interface Invitation { token: string; url: string; expiresAt: string }
type Props = { eventId?: string; eventLabel?: string; returnTo?: string; label?: string; className?: string; initialOpen?: boolean; onExchanged?: () => void };

function exchangeOnCardPage(returnTo: string, eventId?: string) {
  const query = new URLSearchParams({ startExchange: '1', returnTo });
  if (eventId) query.set('eventId', eventId);
  return '/card?' + query.toString();
}

function Issuer({ ownerId, eventId, eventLabel, returnTo, open, dialogId, onClose, onExchanged }: {
  ownerId: string; eventId?: string; eventLabel?: string; returnTo: string; open: boolean; dialogId: string; onClose: () => void;
  onExchanged?: () => void;
}) {
  const [invite, setInvite] = useState<Invitation | null>(null);
  const [personId, setPersonId] = useState('');
  const [guest, setGuest] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const [needsCard, setNeedsCard] = useState(false);
  const [withoutEvent, setWithoutEvent] = useState(false);
  const [copyHelp, setCopyHelp] = useState(false);
  const [notice, setNotice] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const liveId = useId();

  useEffect(() => {
    if (copyHelp) { inputRef.current?.focus(); inputRef.current?.select(); }
  }, [copyHelp]);

  useEffect(() => {
    if (!invite || !open) return;
    const controller = new AbortController();
    const expiry = new Date(invite.expiresAt).getTime();
    let pending = false;
    async function refresh() {
      if (!invite || document.hidden || pending) return;
      pending = true;
      try {
        const response = await fetch('/api/exchanges/' + encodeURIComponent(invite.token), { cache: 'no-store', headers: { 'X-PulseBLR-Owner': ownerId }, signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.ok) {
          const result = await response.json();
          if (!controller.signal.aborted && result.state === 'accepted' && result.personId) {
            setGuest(result.guest === true); setPersonId(result.personId); setInvite(null); setNotice(''); setError('');
            onExchanged?.();
          }
        } else if (response.status === 401 || response.status === 412) {
          setInvite(null); setError('Your sign-in changed. Reload this page to exchange again.');
        } else if (response.status === 404 || response.status === 410) {
          setInvite(null); setNotice('This invitation has ended. You can create another.');
        }
      } catch {
        if (!controller.signal.aborted && Date.now() >= expiry) {
          setInvite(null); setNotice('This invitation has expired.');
        }
      } finally { pending = false; }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    document.addEventListener('visibilitychange', refresh);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [invite, open, ownerId, onExchanged]);

  async function create() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch('/api/exchanges', { method: 'POST', headers: {
        'Content-Type': 'application/json', 'X-PulseBLR-Owner': ownerId,
      }, body: JSON.stringify(eventId && !withoutEvent ? { eventId } : {}) });
      const data = await response.json();
      if (response.ok) {
        setInvite(data); setCopyHelp(false);
      } else if (data.code === 'CARD_REQUIRED') {
        setNeedsCard(true);
      } else if (data.code === 'EVENT_UNAVAILABLE') {
        setWithoutEvent(true); setError('This event cannot be shared with another account.');
      } else {
        setError(response.status === 401 || response.status === 412
          ? 'Your sign-in changed. Reload this page and try again.'
          : 'Could not create your invitation. Please try again.');
      }
    } catch { setError('Could not create your invitation. Check your connection and try again.'); }
    finally { lock.current = false; setBusy(false); }
  }

  async function cancel() {
    if (!invite || lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const response = await fetch('/api/exchanges/' + encodeURIComponent(invite.token), {
        method: 'DELETE', headers: { 'X-PulseBLR-Owner': ownerId },
      });
      if (!response.ok && response.status !== 410 && response.status !== 404) throw new Error();
      setInvite(null); setNotice(response.ok ? 'Invitation cancelled.' : 'This invitation has ended.');
    } catch { setError('Could not cancel the invitation. Please try again.'); }
    finally { lock.current = false; setBusy(false); }
  }

  async function copy() {
    if (!invite) return;
    try { await navigator.clipboard.writeText(invite.url); setNotice('Invitation link copied.'); setCopyHelp(false); }
    catch { setCopyHelp(true); inputRef.current?.focus(); inputRef.current?.select(); setNotice('Select and copy the invitation link.'); }
  }
  async function share() {
    if (!invite) return;
    if (navigator.share) {
      try { await navigator.share({ title: 'Exchange cards on PulseBLR', url: invite.url }); return; }
      catch (e) { if (e instanceof Error && e.name === 'AbortError') return; }
    }
    await copy();
  }

  return <Sheet id={dialogId} labelledBy={dialogId + '-title'} title="Exchange cards" open={open} onClose={onClose}>
    {personId ? <div className="space-y-3">
    <p className="ty-section" role="status">{guest ? 'Guest saved to People' : 'Cards exchanged'}</p>
    <p className="ty-meta">{guest ? 'They received your card and can save it to their phone.' : 'You’ve both saved each other in People.'}</p>
    <ButtonLink href={'/people/' + encodeURIComponent(personId)}>View connection</ButtonLink>
    <Button tone="quiet" onClick={() => setPersonId('')}>Meet someone else</Button>
  </div> : <div className="space-y-4">
    {invite ? <>
      <figure className="grid justify-items-center gap-2">
        <QrCode value={invite.url} size={248} ariaLabel="Single-use card exchange QR code" />
        <figcaption className="ty-meta text-center">One scan is enough. They can send you their details as a guest or exchange PulseBLR cards.</figcaption>
      </figure>
      <p className="ty-meta text-center">Valid until {new Intl.DateTimeFormat('en-IN', { day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'Asia/Kolkata' }).format(new Date(invite.expiresAt))} IST.</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={() => void share()} icon="share">Share invite</Button>
        <Button tone="secondary" onClick={() => void copy()} icon="content_copy">Copy link</Button>
        <Button tone="quiet" disabled={busy} onClick={() => void cancel()}>Cancel invite</Button>
      </div>
      {copyHelp && <label className="block text-sm font-semibold">Invitation link<input readOnly value={invite.url}
        ref={inputRef} aria-describedby={liveId} onFocus={e => e.currentTarget.select()}
        className="mt-1 min-h-11 w-full rounded-[var(--r-touch)] border border-[var(--rule)] bg-[var(--paper)] px-3 text-base" /></label>}
    </> : needsCard ? <ButtonLink href={exchangeSettingsHref(returnTo)}>Set up my card</ButtonLink> : <>
      <p className="ty-meta">Share your public card. Their details go straight to People, even if they don’t have an account.</p>
      {eventId && !withoutEvent && <p className="ty-meta">Both cards will include {eventLabel || 'the selected public event'} as the place you met.</p>}
      <ExchangeConsent ownerId={ownerId} returnTo={returnTo}>
        <p className="ty-meta">Anyone with the invitation can view your card. The first person to accept uses it.</p>
        <Button disabled={busy} onClick={() => void create()}>{busy ? 'Creating…' : withoutEvent ? 'Create invite without event' : 'Create exchange invite'}</Button>
      </ExchangeConsent>
    </>}
    {error && <p role="alert" className="text-sm font-semibold text-[var(--live)]">{error}</p>}
    <p id={liveId} role="status" className="ty-meta empty:hidden">{notice}</p>
  </div>}
  </Sheet>;
}

export default function ExchangeCardsButton({ eventId, eventLabel, returnTo, className, label = 'Exchange cards', initialOpen = false, onExchanged }: Props) {
  const { data: session, status } = useSession();
  const [open, setOpen] = useState(initialOpen);
  const [back, setBack] = useState(returnTo || '/people');
  const id = useId();
  const close = useCallback(() => {
    setOpen(false);
    if (initialOpen) {
      const url = new URL(window.location.href);
      url.searchParams.delete('startExchange');
      window.history.replaceState(window.history.state, '', url.pathname + url.search);
    }
  }, [initialOpen]);
  const resume = exchangeOnCardPage(back, eventId);
  return <>
    <Button tone="secondary" size="sm" className={className} aria-haspopup="dialog" aria-controls={open ? id : undefined}
      aria-expanded={open} onClick={() => {
        setBack(returnTo || currentPageTarget(window.location)); setOpen(true);
      }}>{label}</Button>
    {session?.user?.id && status === 'authenticated'
      ? <Issuer key={session.user.id + ':' + (eventId || '')} ownerId={session.user.id} dialogId={id} onClose={close}
          open={open} eventId={eventId} eventLabel={eventLabel} returnTo={resume} onExchanged={onExchanged} />
      : <Sheet id={id} labelledBy={id + '-title'} title="Exchange cards" open={open} onClose={close}>
        {status === 'loading' ? <p role="status" className="ty-meta">Checking your account…</p>
          : <div className="space-y-4"><p className="ty-meta">Sign in to share a card and save each other in People.</p>
            <ButtonLink href={loginHref(resume)}>Sign in to exchange</ButtonLink></div>}
      </Sheet>}
  </>;
}
