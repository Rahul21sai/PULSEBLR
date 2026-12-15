'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { selectCardShare } from '@/lib/cards/share';
import { parseCardInput } from '@/lib/cards/input';
import type { MyCardDTO } from '@/lib/contacts/types';
import CardLinks from '../cards/CardLinks';
import PersonPortrait from './PersonPortrait';
import { Button, ButtonLink } from '../ui';

export const exchangeSettingsHref = (returnTo: string) =>
  '/settings?exchangeReturn=' + encodeURIComponent(returnTo) + '#my-card';

const field = 'mt-1 min-h-11 w-full rounded-[var(--r-touch)] border border-[var(--rule)] bg-[var(--paper)] px-3 text-base text-[var(--ink)]';

/** Keep first-time members on the invitation. Publishing a card and accepting
 * an exchange are separate decisions, even if the visitor arrived from OAuth. */
function SetUpCard({ ownerId, draft, returnTo, onPublished }: {
  ownerId: string; draft: MyCardDTO; returnTo: string; onPublished: (card: MyCardDTO) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const preview = selectCardShare({ ...draft, enabled: true })?.card;
  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const input = parseCardInput({
      displayName: fields.get('displayName'), email: fields.get('email'), enabled: true,
    });
    if (!input.ok || !input.value.displayName) {
      setError(input.ok ? 'Choose the name on your card.' : 'Check your name and email address.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/me/card', {
        method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-PulseBLR-Owner': ownerId },
        body: JSON.stringify(input.value),
      });
      if (response.status === 401 || response.status === 412) {
        setError('Your account changed. Reload before publishing.');
        return;
      }
      if (!response.ok) throw new Error();
      const { card }: { card: MyCardDTO } = await response.json();
      if (!selectCardShare(card)) throw new Error();
      onPublished(card);
    } catch { setError('Could not confirm publication. Check your connection and try again.'); }
    finally { setSaving(false); }
  }
  return <form className="space-y-3" onSubmit={publish}>
    <h3 className="text-base font-semibold">Set up your card here</h3>
    <p className="ty-meta">Anyone with your card link can see these details. You’ll confirm the exchange separately.</p>
    <label className="block text-sm font-semibold">Name on your card
      <input className={field} required name="displayName" autoComplete="name" maxLength={120} defaultValue={draft.displayName || ''} />
    </label>
    <label className="block text-sm font-semibold">Public email (optional)
      <input className={field} name="email" type="email" autoComplete="off" maxLength={254} defaultValue={draft.email || ''} />
    </label>
    {preview && <div className="space-y-1 break-words">
      {preview.photoUrl && <PersonPortrait name={preview.displayName} photoUrl={preview.photoUrl} className="rounded-full" />}
      <p className="ty-meta empty:hidden">{[preview.role, preview.company].filter(Boolean).join(' · ')}</p>
      {preview.headline && <p className="ty-meta whitespace-pre-line">{preview.headline}</p>}
      <CardLinks card={{ ...preview, email: null }} />
    </div>}
    {error && <p role="alert" className="ty-meta text-[var(--live)]">{error}</p>}
    <Button full type="submit" disabled={saving || !preview}>{saving ? 'Publishing…' : 'Publish my card'}</Button>
    <ButtonLink full href={exchangeSettingsHref(returnTo)} tone="quiet">Edit all card details</ButtonLink>
  </form>;
}

/** The owner sees the same default-card projection the exchange service will share. */
export default function ExchangeConsent({ ownerId, returnTo, children }: {
  ownerId: string; returnTo: string; children: ReactNode;
}) {
  const [draft, setDraft] = useState<MyCardDTO>();
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch('/api/me/card', { cache: 'no-store', headers: { 'X-PulseBLR-Owner': ownerId }, signal: controller.signal });
        if (!response.ok) throw new Error();
        const data: { card: MyCardDTO } = await response.json();
        if (!controller.signal.aborted) setDraft(data.card);
      } catch { if (!controller.signal.aborted) setError(true); }
    }
    void load();
    return () => controller.abort();
  }, [ownerId, reload]);
  if (error) return <div>
    <p role="status" className="ty-meta">Could not load your card.</p>
    <Button tone="secondary" size="sm" className="mt-2" onClick={() => { setError(false); setReload(n => n + 1); }}>Try again</Button>
  </div>;
  if (!draft) return <p role="status" className="ty-meta">Loading your card…</p>;
  const card = selectCardShare(draft)?.card;
  if (!card) return <SetUpCard draft={draft} ownerId={ownerId} returnTo={returnTo} onPublished={setDraft} />;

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
