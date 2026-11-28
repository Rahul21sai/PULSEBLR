'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import QrCode, { downloadQrPng } from '../components/QrCode';
import { Banner, Button, ButtonLink } from '../components/ui';
import CardIdentity from '../components/cards/CardIdentity';
import { eventTokenFromCardUrl, selectCardShare } from '@/lib/cards/share';
import { safeCallbackUrl } from '@/lib/auth-callback-url';
import type { MyCardDTO } from '@/lib/contacts/types';

export default function CardPage() {
  const [card, setCard] = useState<MyCardDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [returnTo, setReturnTo] = useState('/people');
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
      const response = await fetch('/api/me/card', { cache: 'no-store' });
      if (!response.ok) throw new Error();
      setCard((await response.json()).card);
    } catch { setError('Could not load your card. Try again.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      const search = new URLSearchParams(window.location.search);
      const target = safeCallbackUrl(search.get('returnTo'));
      setReturnTo(search.has('returnTo') ? target : '/people');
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

  async function enable() {
    try {
      const response = await fetch('/api/me/card', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: true }) });
      if (!response.ok) throw new Error();
      await load();
    } catch { setError('Could not turn your card on. Try again.'); }
  }

  return <div className="fixed inset-0 flex flex-col bg-[var(--surface)]" data-pulseblr-route="card">
    <div className="flex shrink-0 items-center justify-between px-3 pb-1" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}>
      <Link href={returnTo} aria-label="Close card" className="grid h-11 w-11 place-items-center r-touch bg-[var(--paper)] text-[var(--ink)]"><span aria-hidden="true" className="material-symbols-outlined text-[20px]">close</span></Link>
      <ButtonLink href="/settings#my-card" tone="quiet" icon="edit" className="min-h-11">Edit</ButtonLink>
    </div>
    <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 py-5 text-center">
      {loading ? <div className="skeleton h-[280px] w-[280px] shrink-0" />
        : error ? <div className="w-full max-w-[360px]"><Banner tone="error">{error}</Banner><Button tone="quiet" className="mt-4 min-h-11" onClick={() => void load()}>Try again</Button></div>
        : !card?.enabled ? <div className="max-w-[360px]"><h1 className="ty-section">Your card is off</h1><p className="ty-meta mt-3">Turn it on so someone can scan your code and save the details you choose to publish.</p><div className="mt-5 flex flex-col gap-3"><Button onClick={enable} className="min-h-11">Turn on my card</Button><ButtonLink href="/settings#my-card" tone="quiet" className="min-h-11">Fill in my details first</ButtonLink></div></div>
        : <>
          <label className="mb-5 block w-full max-w-[360px] text-left"><span className="ty-meta">Code to share</span><select value={eventToken ?? '__base__'} onChange={event => choose(event.target.value === '__base__' ? undefined : event.target.value)} className="mt-1.5 min-h-11 w-full r-touch bg-[var(--paper)] px-3 text-[14px] text-[var(--ink)] outline-none focus:shadow-[inset_0_0_0_2px_var(--blue)]">
            <option value="__base__">Base code</option>
            {eventToken !== undefined && !contexts.some(item => item.token === eventToken) && <option value={eventToken} disabled>Event code unavailable</option>}
            {contexts.map(item => <option key={item.token} value={item.token}>{item.folderName}</option>)}
          </select></label>
          {selection ? <><QrCode value={selection.url} size={288} className="shrink-0" ariaLabel="Your selected PulseBLR card QR code" /><div className="mt-5"><CardIdentity card={selection.card} compact /></div><p className="ty-meta mt-5 max-w-[34ch]">Any phone camera can scan this. Your base code always shows your base card. Each event code shows its own published introduction.</p></>
            : <div className="max-w-[360px]"><Banner tone="error">That event code is unavailable. It may have been stopped or archived.</Banner><Button tone="quiet" className="mt-4 min-h-11" onClick={() => choose()}>Show base code</Button></div>}
        </>}
    </div>
    {selection && <div className="shrink-0 p-4" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
      {notice && <div className="mx-auto mb-3 max-w-[360px]"><Banner tone={notice.tone}>{notice.text}</Banner></div>}
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button tone="quiet" className="min-h-11" icon="download" onClick={() => void downloadQrPng(selection.url, 'pulseblr-card.png').catch(() => setNotice({ tone: 'error', text: 'Could not save the image. Try a screenshot.' }))}>Save image</Button>
        <Button tone="quiet" className="min-h-11" icon="content_copy" onClick={copyLink}>Copy link</Button>
        <Button tone="quiet" className="min-h-11" icon="share" onClick={share}>Share</Button>
      </div>
    </div>}
  </div>;
}
