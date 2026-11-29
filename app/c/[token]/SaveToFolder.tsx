'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { newClientId, saveContact, startAutoDrain } from '@/lib/scan/outbox';
import { publicCardToContactFields } from '@/lib/cards/to-contact';
import type { FolderDTO, PublicCardDTO } from '@/lib/contacts/types';
import ContactFields, { type ContactDraft, useTagVocabulary } from '@/app/components/scan/ContactFields';
import FolderPicker, { useFolderChoices } from '@/app/components/scan/FolderPicker';
import ExchangeCardsButton from '@/app/components/people/ExchangeCardsButton';
import { Banner, Button } from '@/app/components/ui';

export default function SaveToFolder({ card }: { card: PublicCardDTO }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const returnPath = `${pathname}${searchParams.size ? `?${searchParams}` : ''}`;
  const choices = useFolderChoices();
  const [draft, setDraft] = useState<ContactDraft>(() => publicCardToContactFields(card));
  const [showAll, setShowAll] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedTo, setSavedTo] = useState<{ name: string; folderId: string | null; eventId?: string; queued: boolean; withoutEvent: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tagVocabulary = useTagVocabulary();
  const attempt = useRef<{ clientId: string; scannedAt: string } | null>(null);
  const saveLock = useRef(false);
  const completed = useRef(false);

  useEffect(() => startAutoDrain(), []);

  async function save(folder?: FolderDTO) {
    if (saveLock.current || completed.current) return;
    if (!draft.name.trim()) { setError('Add their name before saving.'); return; }
    saveLock.current = true;
    setSaving(true);
    setError(null);
    attempt.current ??= { clientId: newClientId(), scannedAt: new Date().toISOString() };
    try {
      const result = await saveContact({
        ...publicCardToContactFields(card),
        ...draft,
        name: draft.name.trim(),
        ...attempt.current,
        ...(folder ? { folderId: folder._id } : { withoutEvent: true }),
        rawPayload: window.location.href,
        capturedVia: 'card-page',
      });
      if (result.outcome !== 'saved' && result.outcome !== 'queued') {
        setError(result.outcome === 'lost'
          ? `Not saved. ${result.reason ?? 'Keep these details and try again.'}`
          : `Kept on this device. ${result.reason ?? 'Open Folders to fix this capture.'}`);
        return;
      }
      completed.current = true;
      const saved = result.contact as { folderId?: string } | undefined;
      setSavedTo({ name: folder?.name ?? 'Not at an event', folderId: folder?._id ?? saved?.folderId ?? null, eventId: folder?.eventId ?? undefined, queued: result.outcome === 'queued', withoutEvent: !folder || Boolean(folder.implicit) });
    } catch {
      setError('Could not confirm this save. Your details are still here; try again.');
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  if (savedTo) {
    return (
      <section className="mt-4 border border-[var(--rule)] bg-[var(--surface)] p-5 text-center">
        <span aria-hidden="true" className="material-symbols-outlined text-[28px] text-[var(--accent)]">check_circle</span>
        <p className="mt-1.5 break-words text-[14px] font-semibold text-[var(--ink)]">{savedTo.withoutEvent ? savedTo.queued ? 'Queued on this device without an event' : 'Saved without an event' : `${savedTo.queued ? 'Queued on this device for' : 'Saved to'} ${savedTo.name}`}</p>
        {savedTo.queued && <p className="mt-1 text-[12.5px] text-[var(--ink-2)]">It will upload when you reconnect.</p>}
        {savedTo.queued ? (
          <Link href={`/card?returnTo=${encodeURIComponent(returnPath)}`} className="mt-4 inline-flex min-h-11 items-center justify-center text-[var(--accent)] underline">Show my card</Link>
        ) : <div className="mt-4">
          <ExchangeCardsButton label="Share my card back" eventId={savedTo.eventId}
            returnTo={savedTo.withoutEvent || !savedTo.folderId ? '/people' : `/folders/${savedTo.folderId}`} />
        </div>}
      </section>
    );
  }

  return (
    <section className="mt-4 border border-[var(--rule)] bg-[var(--surface)] p-5">
      <h2 className="ty-section font-sans">Review and save</h2>
      <p className="mt-1 text-[13px] text-[var(--ink-2)]">Save them now or choose an event below. Notes and reminders stay in your own list.</p>
      {error && <div className="mt-3"><Banner tone="error">{error}</Banner></div>}
      <fieldset disabled={saving} className="mt-5 min-w-0 border-0 p-0">
        <ContactFields draft={draft} onChange={setDraft} showAll={showAll} onToggleShowAll={() => setShowAll(true)} tagSuggestions={tagVocabulary} />
      </fieldset>
      <Button className="mt-6 min-h-11" full tone="primary" disabled={saving} onClick={() => void save()}>Just save them</Button>
      <p className="mt-2 text-center text-[12.5px] text-[var(--ink-2)]">Saves to your people without an event.</p>
      <h3 className="mb-3 mt-6 text-[14px] font-semibold text-[var(--ink)]">Save to your folder</h3>
      <FolderPicker {...choices} folders={choices.folders.filter(folder => !folder.implicit)} onRetry={() => void choices.load()} onSelect={folder => void save(folder)} onCreated={choices.include} disabled={saving} createLabel="Create folder and save" />
      <Link href={`/card?returnTo=${encodeURIComponent(returnPath)}`} className="mt-4 flex min-h-11 items-center justify-center gap-2 r-touch border border-[var(--rule)] bg-[var(--paper)] px-3 text-center text-[13.5px] font-semibold text-[var(--ink)] pressable">
        <span aria-hidden="true" className="material-symbols-outlined text-[18px]">qr_code_2</span>Show them my code instead
      </Link>
    </section>
  );
}
