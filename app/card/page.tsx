'use client';

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useCallback, useEffect, useState } from 'react';
import QrCode, { downloadQrPng } from '../components/QrCode';
import { Banner, Button, ButtonLink } from '../components/ui';
import CardIdentity from '../components/cards/CardIdentity';
import GuestRepliesToggle from '../components/cards/GuestRepliesToggle';
import ExchangeCardsButton from '../components/people/ExchangeCardsButton';
import { exchangeSettingsHref } from '../components/people/ExchangeConsent';
import styles from '../components/cards/CardDesign.module.css';
import { eventTokenFromCardUrl, selectCardShare } from '@/lib/cards/share';
import { safeCallbackUrl } from '@/lib/auth-callback-url';
import type { MyCardDTO } from '@/lib/contacts/types';

export default function CardPage() {
  const { data: session } = useSession();
  const ownerId = session?.user?.id;
  return ownerId ? <OwnerCard key={ownerId} ownerId={ownerId} />
    : <main data-pulseblr-route="card" role="status" className="p-6 ty-meta">Checking your account…</main>;
}

function OwnerCard({ ownerId }: { ownerId: string }) {
  const [card, setCard] = useState<MyCardDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [returnTo, setReturnTo] = useState('/people');
  const [exchangeStart, setExchangeStart] = useState(false);
  const [exchangeEvent, setExchangeEvent] = useState<string>();
  const [eventToken, setEventToken] = useState<string | undefined>();
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const selection = card ? selectCardShare(card, eventToken) : null;
  const contexts = (card?.presentations ?? []).flatMap(item => {
    const token = eventTokenFromCardUrl(item.url);
    return item.enabled && !item.archived && token ? [{ ...item, token }] : [];
  });

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const response = await fetch('/api/me/card', { cache: 'no-store', headers: { 'X-PulseBLR-Owner': ownerId } });
      if (!response.ok) throw new Error();
      setCard((await response.json()).card);
    } catch { setError('Could not load your card. Try again.'); }
    finally { setLoading(false); }
  }, [ownerId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const search = new URLSearchParams(window.location.search);
      const target = safeCallbackUrl(search.get('returnTo'));
      setReturnTo(search.has('returnTo') ? target : '/people');
      setExchangeStart(search.get('startExchange') === '1');
      setExchangeEvent(search.get('eventId') || undefined);
      const tokens = search.getAll('event');
      setEventToken(tokens.length === 0 ? undefined : tokens.length === 1 ? tokens[0] : '');
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  function choose(token?: string) {
    setEventToken(token); setNotice(null);
    const url = new URL(window.location.href);
    if (token === undefined) url.searchParams.delete('event'); else url.searchParams.set('event', token);
    window.history.replaceState(null, '', url.pathname + url.search);
  }

  async function copyLink() {
    if (!selection) return;
    try {
      if (!navigator.clipboard) throw new Error();
      await navigator.clipboard.writeText(selection.url);
      setNotice({ tone: 'ok', text: 'Link copied.' });
    } catch { setNotice({ tone: 'error', text: 'Could not copy. Your browser blocked clipboard access.' }); }
  }

  async function share() {
    if (!selection) return;
    if (navigator.share) {
      try { await navigator.share({ title: selection.card.displayName, url: selection.url }); return; }
      catch (failure) { if (failure instanceof Error && failure.name === 'AbortError') return; }
    }
    await copyLink();
  }

  async function updateCard(body: { enabled: true } | { allowGuestReplies: boolean }) {
    setPublishing(true);
    setNotice(null);
    try {
      const response = await fetch('/api/me/card', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-PulseBLR-Owner': ownerId }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error();
      setCard((await response.json()).card);
    } catch {
      if ('enabled' in body) setError('Could not turn your card on. Try again.');
      else setNotice({ tone: 'error', text: 'Could not change guest replies. Try again.' });
    }
    finally { setPublishing(false); }
  }

  const exchangeEventId = contexts.find(item => item.token === eventToken)?.eventId || exchangeEvent;
  const settingsHref = exchangeStart
    ? exchangeSettingsHref('/card?' + new URLSearchParams({startExchange: '1', returnTo, ...(exchangeEventId ? {eventId: exchangeEventId} : {})}))
    : '/settings#my-card';

  return <main className="fixed inset-0 flex flex-col bg-[var(--paper)]" data-pulseblr-route="card">
    <div className="shrink-0 border-b border-[var(--rule)] bg-[var(--surface)] px-3 pb-2" style={{ paddingTop: 'max(8px, env(safe-area-inset-top))' }}>
      <div className="mx-auto flex w-full max-w-[44rem] items-center gap-2">
        <Link href={returnTo} aria-label="Close card" className="grid h-11 w-11 place-items-center r-touch text-[var(--ink)] pressable hover:bg-[var(--paper)]">
          <span aria-hidden="true" className="material-symbols-outlined text-[20px]">close</span>
        </Link>
        <h1 className="mr-auto font-sans text-[16px] font-bold text-[var(--ink)]">My card</h1>
        <ButtonLink href={settingsHref} tone="quiet" icon="edit" className="min-h-11">Edit card</ButtonLink>
      </div>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6 sm:py-8">
      <div className={styles.ownerCard}>
      {loading ? <div className="skeleton min-h-64 rounded-xl" role="status"><span className="sr-only">Loading your card</span></div>
        : error ? <div><Banner tone="error">{error}</Banner><Button tone="quiet" className="mt-4 min-h-11" onClick={() => void load()}>Try again</Button></div>
        : !card?.enabled ? <section className={`${styles.stock} p-6 sm:p-8`}>
          <h2 className="ty-section">Your card is off</h2>
          <p className="ty-meta mt-3">Turn it on so someone can scan your code and save the details you choose to publish.</p>
          <div className="mt-5 flex flex-wrap gap-2"><Button onClick={() => void updateCard({ enabled: true })} disabled={publishing} className="min-h-11">{publishing ? 'Turning on…' : 'Turn on my card'}</Button><ButtonLink href={settingsHref} tone="quiet" className="min-h-11">Fill in my details first</ButtonLink></div>
        </section> : <>
          {(contexts.length > 0 || eventToken !== undefined) && <label className="mb-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="text-[13px] font-semibold text-[var(--ink)]">Code to share</span>
            <select value={eventToken ?? '__base__'} onChange={event => choose(event.target.value === '__base__' ? undefined : event.target.value)} className="min-h-11 min-w-0 max-w-full flex-1 r-touch border border-[var(--rule)] bg-[var(--surface)] px-3 text-base text-[var(--ink)] sm:flex-none">
            <option value="__base__">Base code</option>
            {eventToken !== undefined && !contexts.some(item => item.token === eventToken) && <option value={eventToken} disabled>Event code unavailable</option>}
            {contexts.map(item => <option key={item.token} value={item.token}>{item.folderName}</option>)}
          </select></label>}
          {selection ? <div className={`${styles.stock} ${styles.split}`}>
            <CardIdentity card={selection.card} compact />
            <figure className={styles.qr}>
              <QrCode value={selection.url} size={264} ariaLabel="Your selected PulseBLR card QR code" />
              <figcaption className="ty-meta">
                {card.allowGuestReplies ? 'Scan to exchange details.' : 'Scan to save this card.'} No sign-in needed.
              </figcaption>
            </figure>
          </div>
            : <div className="max-w-[360px]"><Banner tone="error">That event code is unavailable. It may have been stopped or archived.</Banner><Button tone="quiet" className="mt-4 min-h-11" onClick={() => choose()}>Show base code</Button></div>}
          {selection && <div className="mt-4">
            <GuestRepliesToggle enabled={!!card.allowGuestReplies} busy={publishing}
              onChange={allowGuestReplies => void updateCard({ allowGuestReplies })} />
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--rule)] pt-4">
              <ExchangeCardsButton initialOpen={exchangeStart} returnTo={returnTo} eventId={exchangeEventId} />
              <ButtonLink href="/people?view=cards" tone="quiet" className="min-h-11">View cards in People</ButtonLink>
            </div>
          </div>}
        </>}
      </div>
    </div>
    {selection && <div className="shrink-0 border-t border-[var(--rule)] bg-[var(--surface)] px-3 pt-3" style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
      {notice && <div className="mx-auto mb-3 max-w-[40rem]"><Banner tone={notice.tone}>{notice.text}</Banner></div>}
      <div className={styles.ownerActions}>
        <Button icon="share" onClick={share}>Share</Button>
        <Button tone="secondary" icon="content_copy" onClick={copyLink}>Copy link</Button>
        <Button tone="quiet" icon="download" onClick={() => void downloadQrPng(selection.url, 'pulseblr-card.png').catch(() => setNotice({ tone: 'error', text: 'Could not save the image. Try a screenshot.' }))}>Save image</Button>
      </div>
    </div>}
  </main>;
}
