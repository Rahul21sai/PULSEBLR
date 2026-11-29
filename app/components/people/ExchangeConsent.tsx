'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { selectCardShare } from '@/lib/cards/share';
import type { MyCardDTO, PublicCardDTO } from '@/lib/contacts/types';
import CardLinks from '../cards/CardLinks';
import PersonPortrait from './PersonPortrait';
import { Button, ButtonLink } from '../ui';

export const exchangeSettingsHref = (returnTo: string) =>
  '/settings?exchangeReturn=' + encodeURIComponent(returnTo) + '#my-card';

/** The owner sees the same default-card projection the exchange service will share. */
export default function ExchangeConsent({ ownerId, returnTo, children }: {
  ownerId: string; returnTo: string; children: ReactNode;
}) {
  const [card, setCard] = useState<PublicCardDTO | null>();
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch('/api/me/card', { cache: 'no-store', headers: { 'X-PulseBLR-Owner': ownerId }, signal: controller.signal });
        if (!response.ok) throw new Error();
        const data: { card: MyCardDTO } = await response.json();
        if (!controller.signal.aborted) setCard(selectCardShare(data.card)?.card ?? null);
      } catch { if (!controller.signal.aborted) setError(true); }
    }
    void load();
    return () => controller.abort();
  }, [ownerId, reload]);
  if (error) return <div>
    <p role="status" className="ty-meta">Could not load your card.</p>
    <Button tone="secondary" size="sm" className="mt-2" onClick={() => { setError(false); setReload(n => n + 1); }}>Try again</Button>
  </div>;
  if (card === undefined) return <p role="status" className="ty-meta">Loading your card…</p>;
  if (!card) return <div className="space-y-3">
    <p className="ty-meta">Choose the details on your PulseBLR card and turn it on to exchange.</p>
    <ButtonLink href={exchangeSettingsHref(returnTo)}>Set up my card</ButtonLink>
  </div>;

  return <div className="space-y-4">
    <details className="rounded-[var(--r-flat)] border border-[var(--rule)] bg-[var(--paper)] px-3">
      <summary className="cursor-pointer py-3 text-sm font-semibold text-[var(--ink)]">What I’ll share</summary>
      <div className="pb-3">
        <div className="flex min-w-0 items-center gap-3">
          <PersonPortrait name={card.displayName} photoUrl={card.photoUrl} className="rounded-full" />
          <div className="min-w-0 break-words"><p className="font-semibold">{card.displayName}</p>
            <p className="ty-meta">{[card.role, card.company].filter(Boolean).join(' · ')}</p></div>
        </div>
        {card.headline && <p className="ty-meta mt-2 whitespace-pre-line break-words">{card.headline}</p>}
        <CardLinks card={card} />
        <ButtonLink href={exchangeSettingsHref(returnTo)} size="sm" tone="quiet" className="mt-2">Edit my card</ButtonLink>
      </div>
    </details>
    {children}
  </div>;
}
