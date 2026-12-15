'use client';

import { useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { loginHref } from '@/lib/auth-callback-url';
import { publicCardWebLinks } from '@/lib/cards/public-card';
import type { PublicCardDTO } from '@/lib/contacts/types';
import CardIdentity from '@/app/components/cards/CardIdentity';
import CardLinks from '@/app/components/cards/CardLinks';
import GuestReply from '@/app/components/cards/GuestReply';
import ExchangeConsent from '@/app/components/people/ExchangeConsent';
import { Button, ButtonLink } from '@/app/components/ui';
import styles from '@/app/components/cards/CardDesign.module.css';

type Data = {
  state: 'open' | 'own' | 'accepted'; event: { id: string; title: string } | null;
  expiresAt: string; card: PublicCardDTO | null; personId?: string;
};

function Invitation({ token, ownerId }: { token: string; ownerId?: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const lock = useRef(false);
  const api = '/api/exchanges/' + encodeURIComponent(token);
  const returnTo = '/exchange/' + encodeURIComponent(token);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const res = await fetch(api, { cache: 'no-store', headers: ownerId ? { 'X-PulseBLR-Owner': ownerId } : {}, signal: controller.signal });
        if (controller.signal.aborted) return;
        if (res.status === 404 || res.status === 410) { setUnavailable(true); return; }
        const info: Data = await res.json();
        if (!res.ok) {
          if (res.status === 400) { setUnavailable(true); return; }
          if (res.status === 412) { setError('Your account changed. Reload this invitation and try again.'); return; }
          throw new Error();
        }
        if (!controller.signal.aborted) setData(info);
      } catch { if (!controller.signal.aborted) setError('Could not load this invitation. Check your connection and try again.'); }
    }
    void load();
    return () => controller.abort();
  }, [api, ownerId, retry]);

  async function accept() {
    if (!ownerId || !data || lock.current) return;
    lock.current = true;
    setBusy(true); setError('');
    try {
      const res = await fetch(api, { method: 'POST', headers: {
        'Content-Type': 'application/json', 'X-PulseBLR-Owner': ownerId,
      }, body: JSON.stringify({ accept: true }) });
      const result = await res.json();
      if (res.ok && result.accepted) setData({ ...data, state: 'accepted', personId: result.personId });
      else if (res.status === 410 || res.status === 404 || result.code === 'EVENT_UNAVAILABLE') setUnavailable(true);
      else if (result.code === 'CARD_REQUIRED') setRevision(n => n + 1);
      else if (result.code === 'SELF_EXCHANGE') setData({ ...data, state: 'own' });
      else if (res.status === 401 || res.status === 412) setError('Your sign-in changed. Reload this invitation and try again.');
      else throw new Error();
    } catch { setError('Could not confirm the exchange. You can safely try again.'); }
    finally { lock.current = false; setBusy(false); }
  }

  if (unavailable) return <section className={styles.exchangePanel}>
    <h1 className="ty-section">Invitation unavailable</h1>
    <p className="ty-meta">This link may have expired, been used or been cancelled. Ask the person you met for a new invite.</p>
    <ButtonLink href="/" tone="secondary">Browse events</ButtonLink>
  </section>;
  if (!data) return <section className={styles.exchangePanel}>
    <h1 className="ty-section">Exchange cards</h1>
    <p role="status" className="ty-meta">{error || 'Opening your invitation…'}</p>
    {error && <Button tone="secondary" onClick={() => { setError(''); setRetry(n => n + 1); }}>Try again</Button>}
  </section>;
  if (data.state === 'accepted') return <section className={styles.exchangePanel}>
    <h1 className="ty-section">Cards exchanged</h1>
    <p className="ty-meta">You’ve both saved each other in People.</p>
    {data.event && <p className="ty-meta">You met at {data.event.title}.</p>}
    <ButtonLink href={data.personId ? '/people/' + encodeURIComponent(data.personId) : '/people'}>View connection</ButtonLink>
  </section>;

  return <>
    {data.card && <section className={styles.stock}>
      <CardIdentity card={data.card} />
      {(data.card.email || data.card.phone || publicCardWebLinks(data.card).length > 0) && <details className="px-5 sm:px-6">
        <summary className="cursor-pointer py-3 text-sm font-semibold text-[var(--accent)]">Card details</summary>
        <div className="pb-3"><CardLinks card={data.card} /></div>
      </details>}
    </section>}
    <section className={styles.exchangePanel}>
      <h2 className="ty-section">{data.state === 'own' ? 'Your exchange invitation' : 'Exchange cards'}</h2>
      {data.event && <p className="ty-meta">Met at <strong>{data.event.title}</strong></p>}
      {data.state === 'own' ? <p className="ty-meta">Show this invitation to the person you met. They can review your card and choose to share theirs back.</p>
        : <>
          {!ownerId ? <>
            <p className="ty-meta">Sign in to save each other in People. You’ll return here to review your card before sharing.</p>
            <ButtonLink full href={loginHref(returnTo)}>Sign in to exchange</ButtonLink>
            <div className="grid gap-3 border-t border-[var(--rule)] pt-4">
              <h3 className="text-sm font-semibold">Prefer to use your phone contacts?</h3>
              <a href={api + '?format=vcf'} download="contact.vcf"
                className="pressable inline-flex min-h-11 items-center justify-center gap-2 r-touch border border-[var(--rule)] text-sm font-semibold text-[var(--accent)]">
                <span className="material-symbols-outlined" aria-hidden="true">person_add</span>Save to contacts
              </a>
              <GuestReply />
            </div>
          </> : <>
            <p className="ty-meta">Accepting saves each of you in the other’s People list. Only your published card details are shared.</p>
            <ExchangeConsent key={revision} ownerId={ownerId} returnTo={returnTo}>
              <Button full disabled={busy} onClick={() => void accept()}>{busy ? 'Exchanging…' : 'Accept and share my card'}</Button>
            </ExchangeConsent>
          </>}
          {error && <p role="alert" className="ty-meta text-[var(--live)]">{error}</p>}
        </>}
    </section>
  </>;
}

export default function ExchangeInvitation({ token }: { token: string }) {
  const { data: session, status } = useSession();
  const ownerId = session?.user?.id;
  return <main className="min-h-dvh bg-[var(--paper)] px-3 py-6 sm:px-6 sm:py-12">
    <div className={styles.publicCard}>
      {status === 'loading' ? <p className="ty-meta" role="status">Opening your invitation…</p>
        : <Invitation key={token + ':' + (ownerId || 'guest')} token={token} ownerId={ownerId} />}
    </div>
  </main>;
}
