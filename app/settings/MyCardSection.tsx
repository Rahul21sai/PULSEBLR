'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { safeCallbackUrl } from '@/lib/auth-callback-url';
import QrCode, { downloadQrPng } from '../components/QrCode';
import CardIdentity from '../components/cards/CardIdentity';
import CardLinks from '../components/cards/CardLinks';
import GuestRepliesToggle from '../components/cards/GuestRepliesToggle';
import styles from '../components/cards/CardDesign.module.css';
import { Banner, Button, ButtonLink } from '../components/ui';
import { resolveCardPresentation } from '@/lib/cards/public-card';
import { MAX_CARD_LINKS, MAX_CARD_LINK_LABEL } from '@/lib/cards/input';
import { eventTokenFromCardUrl } from '@/lib/cards/share';
import type { CardLink, CardPresentationDTO, FolderDTO, MyCardDTO, PublicCardDTO } from '@/lib/contacts/types';

const FIELD_CLASS = 'mt-1.5 min-h-11 w-full rounded-[var(--r-touch)] bg-[var(--paper)] px-3.5 py-2 text-[16px] text-[var(--ink)] outline-none focus:shadow-[inset_0_0_0_2px_var(--blue)]';
const BASE_FIELDS = ['displayName', 'headline', 'company', 'role', 'location', 'linkedin', 'instagram', 'x', 'github', 'website', 'email', 'phone', 'photoUrl'] as const;
type BaseField = typeof BASE_FIELDS[number];
type BaseDraft = Record<BaseField, string>;
type LinkDraft = CardLink & { key: string };
type PresentationDraft = { headline: string; photoUrl: string; eventLabel: string };
const EMPTY_PRESENTATION: PresentationDraft = { headline: '', photoUrl: '', eventLabel: '' };

function baseDraft(card: MyCardDTO): BaseDraft {
  return Object.fromEntries(BASE_FIELDS.map(key => [key, card[key] ?? ''])) as BaseDraft;
}

function linkDrafts(card: MyCardDTO): LinkDraft[] {
  return (card.links ?? []).map((link, index) => ({ ...link, key: `saved-${index}` }));
}

function presentationDraft(presentation?: CardPresentationDTO): PresentationDraft {
  return { headline: presentation?.headline ?? '', photoUrl: presentation?.photoUrl ?? '', eventLabel: presentation?.eventLabel ?? '' };
}

function BioInput({ label, value, disabled, placeholder, onChange }: {
  label: string; value: string; disabled: boolean; placeholder?: string; onChange: (value: string) => void;
}) {
  const inputId = useId();
  return <div className="block"><label htmlFor={inputId} className="ty-meta text-[var(--ink)]">{label}</label>
    <textarea id={inputId} rows={3} maxLength={200} disabled={disabled} placeholder={placeholder} value={value}
      onChange={event => onChange(event.target.value)} className={`${FIELD_CLASS} resize-y leading-relaxed`} />
  </div>;
}

export default function MyCardSection() {
  const [card, setCard] = useState<MyCardDTO | null>(null);
  const [exchangeReturn, setExchangeReturn] = useState('');
  const [draft, setDraft] = useState<BaseDraft | null>(null);
  const [cardStyle, setCardStyle] = useState<NonNullable<MyCardDTO['cardStyle']>>('jade');
  const [links, setLinks] = useState<LinkDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [eventDraft, setEventDraft] = useState<PresentationDraft>(EMPTY_PRESENTATION);
  const [newEventOpen, setNewEventOpen] = useState(false);
  const [newEvent, setNewEvent] = useState({ name: '', date: '', ...EMPTY_PRESENTATION });
  const createLock = useRef(false);
  const createAttempt = useRef<{ key: string; knownFolderIds: Set<string>; unconfirmed: boolean } | null>(null);
  const selected = card?.presentations?.find(presentation => presentation.folderId === selectedId);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/me/card', { cache: 'no-store' });
      if (!res.ok) throw new Error();
      const data: { card: MyCardDTO } = await res.json();
      setCard(data.card);
      setDraft(baseDraft(data.card));
      setCardStyle(data.card.cardStyle ?? 'jade');
      setLinks(linkDrafts(data.card));
      setSelectedId(data.card.activeFolderId ?? '');
      setEventDraft(presentationDraft(data.card.presentations?.find(item => item.folderId === data.card.activeFolderId)));
      setStatus(null);
    } catch {
      setStatus({ tone: 'error', text: 'Could not load your card. Try again.' });
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      const target = safeCallbackUrl(new URLSearchParams(window.location.search).get('exchangeReturn'));
      if (/^\/exchange\/[A-Za-z0-9_-]+$/.test(target) || target.startsWith('/card?startExchange=1&')) setExchangeReturn(target);
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function patch(body: Record<string, unknown>, message: string) {
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch('/api/me/card', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save your card. Try again.');
      setCard(data.card);
      if (BASE_FIELDS.some(key => key in body)) setDraft(baseDraft(data.card));
      if ('links' in body) setLinks(linkDrafts(data.card));
      if ('cardStyle' in body) setCardStyle(data.card.cardStyle ?? 'jade');
      setStatus({ tone: 'ok', text: message });
      setConfirmRotate(false);
    } catch (error) {
      setStatus({ tone: 'error', text: error instanceof Error ? error.message : 'Could not save your card. Try again.' });
    } finally { setSaving(false); }
  }

  async function copyLink() {
    if (!card?.url) return;
    try {
      if (!navigator.clipboard) throw new Error();
      await navigator.clipboard.writeText(card.url);
      setStatus({ tone: 'ok', text: 'Link copied.' });
    } catch { setStatus({ tone: 'error', text: 'Could not copy the link. Open the full screen card and try again.' }); }
  }

  async function createEvent() {
    if (createLock.current || saving) return;
    createLock.current = true;
    setSaving(true); setStatus(null);
    const submitted = { ...newEvent, name: newEvent.name.trim() };
    const attemptKey = JSON.stringify([submitted.name, submitted.date]);
    const recovering = createAttempt.current?.key === attemptKey && createAttempt.current.unconfirmed;
    let response: Response | undefined;
    let postStarted = false;
    try {
      if (!recovering) {
        const existingResponse = await fetch('/api/folders?archived=true', { cache: 'no-store' });
        const existing = await existingResponse.json() as { folders?: FolderDTO[] };
        if (!existingResponse.ok || !Array.isArray(existing.folders)) throw new Error('Could not check your events. Try again.');
        createAttempt.current = { key: attemptKey, knownFolderIds: new Set(existing.folders.map(folder => folder._id)), unconfirmed: false };
      }
      postStarted = true;
      response = await fetch('/api/folders', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: submitted.name, ...(submitted.date ? { eventDate: `${submitted.date}T12:00:00+05:30` } : {}) }) });
      const data = await response.json() as { folder?: FolderDTO; error?: string };
      const matchingDate = data.folder && (submitted.date
        ? Boolean(data.folder.eventDate) && new Date(data.folder.eventDate!).getTime() === new Date(`${submitted.date}T12:00:00+05:30`).getTime()
        : !data.folder.eventDate);
      const recovered = response.status === 409 && recovering && data.folder && matchingDate &&
        data.folder.name === submitted.name && !createAttempt.current?.knownFolderIds.has(data.folder._id);
      if ((!response.ok && !recovered) || !data.folder) throw new Error(data.error || 'Could not create the event. Try again.');
      const folder = data.folder;
      const profile = { headline: submitted.headline, photoUrl: submitted.photoUrl, eventLabel: submitted.eventLabel };
      createAttempt.current = null;
      setCard(current => current ? { ...current, presentations: [...(current.presentations ?? []).filter(item => item.folderId !== folder._id), {
        folderId: folder._id, folderName: folder.name, archived: false, enabled: false, url: null,
      }] } : current);
      setSelectedId(folder._id); setEventDraft(profile); setNewEventOpen(false);
      setNewEvent({ name: '', date: '', ...EMPTY_PRESENTATION });
      setStatus({ tone: 'ok', text: 'Event created. Check the preview, then save privately or publish.' });
    } catch (failure) {
      const unconfirmed = postStarted && (!response || response.ok || response.status >= 500);
      if (createAttempt.current?.key === attemptKey) createAttempt.current.unconfirmed = unconfirmed;
      setStatus({ tone: 'error', text: unconfirmed ? 'Could not confirm event creation. Try again with the same name and date.'
        : failure instanceof Error ? failure.message : 'Could not create the event. Try again.' });
    }
    finally { createLock.current = false; setSaving(false); }
  }

  function field(key: BaseField, label: string, type = 'text', placeholder?: string) {
    if (key === 'headline') return <BioInput label={label} value={draft?.headline ?? ''} disabled={saving} placeholder={placeholder}
      onChange={value => setDraft(current => current ? { ...current, headline: value } : current)} />;
    return <label className="block"><span className="ty-meta text-[var(--ink)]">{label}</span>
      <input type={type} value={draft?.[key] ?? ''} disabled={saving} placeholder={placeholder} maxLength={key === 'location' ? 80 : undefined}
        onChange={event => setDraft(current => current ? { ...current, [key]: event.target.value } : current)} className={FIELD_CLASS} />
    </label>;
  }

  if (loading) return <section id="my-card" className="border border-[var(--rule)] p-5" aria-label="Loading your card"><div className="skeleton h-5 w-1/3" /><div className="skeleton mt-4 h-24" /></section>;
  if (!card || !draft) return <section id="my-card" className="border border-[var(--rule)] p-5"><Banner tone="error">{status?.text ?? 'Could not load your card.'}</Banner><Button onClick={() => void load()} className="mt-3 min-h-11">Try again</Button></section>;

  function preview(base: MyCardDTO | BaseDraft, event?: PresentationDraft): PublicCardDTO {
    return {
      displayName: base.displayName?.trim() || card?.displayName || 'Your card',
      role: base.role, company: base.company, location: base.location, cardStyle: event ? card?.cardStyle : cardStyle,
      linkedin: base.linkedin, instagram: base.instagram, website: base.website, x: base.x, github: base.github,
      email: base.email, phone: card?.revealPhone ? base.phone : null,
      links: event ? card?.links : links.map(link => ({ label: link.label, url: link.url })),
      ...resolveCardPresentation(base, event ? { ...event, enabled: true } : undefined),
    };
  }
  const basePreview = preview(draft);
  const eventPreview = selected && preview(card, eventDraft);
  const active = card.presentations?.find(item => item.folderId === card.activeFolderId && item.enabled && !item.archived);

  return (
    <section id="my-card" className="border border-[var(--rule)] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1"><h2 className="ty-section text-[var(--ink)]">My card</h2>
          <p className="ty-meta mt-1">{card.enabled ? 'Your saved details are visible to anyone with your link.' : 'Prepare your card privately, then publish it.'}</p></div>
        <label className="inline-flex min-h-11 items-center gap-3 ty-meta text-[var(--ink)]">
          Card {card.enabled ? 'on' : 'off'}
          <span className="toggle-wrap"><input type="checkbox" aria-label="Publish my card" checked={card.enabled} disabled={saving}
            onChange={event => void patch({ enabled: event.target.checked }, event.target.checked ? 'Card published.' : 'Card turned off.')} /><span className="toggle-track" /></span>
        </label>
      </div>
      {exchangeReturn && <div className="mt-4 flex flex-wrap items-center gap-3">
        {card.enabled ? <ButtonLink href={exchangeReturn}>Continue card exchange</ButtonLink>
          : <p className="ty-meta">Turn on your card to continue the exchange.</p>}
      </div>}
      {status && <div className="mt-4" role="status"><Banner tone={status.tone}>{status.text}</Banner></div>}
      <form className="mt-5 space-y-4" onSubmit={event => { event.preventDefault(); void patch({ ...draft, cardStyle, links: links.map(link => ({ label: link.label, url: link.url })) }, 'Base card saved.'); }}>
        <div className="grid gap-5 md:grid-cols-2">
          <div className="min-w-0">
            <div className={styles.stock} role="group" aria-label="Base card preview"><CardIdentity card={basePreview} compact /></div>
            <fieldset disabled={saving} className="mt-4">
              <legend className="ty-meta text-[var(--ink)]">Card style</legend>
              <div className={styles.choices}>
                {(['jade', 'ink', 'ivory'] as const).map(style => (
                  <label key={style} className={styles.choice}>
                    <input type="radio" name="cardStyle" value={style} checked={style === cardStyle} onChange={() => setCardStyle(style)} />
                    <span aria-hidden="true" data-stock={style} className={styles.swatch}>
                      {style === cardStyle && <svg width="14" height="14" viewBox="0 0 16 16" fill="none"
                        stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m3 8 3 3 7-7" /></svg>}
                    </span>
                    {style[0].toUpperCase() + style.slice(1)}
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="ty-meta mt-2">Save your base card to apply this style to all your card links.</p>
          </div>
          <div className="space-y-3">
            {field('displayName', 'Name on the card')}
            {field('role', 'Role')}
            {field('company', 'Company')}
            {field('location', 'Location', 'text', 'City or region (optional)')}
          </div>
        </div>
        {field('headline', 'Bio')}
        {field('photoUrl', 'Photo URL', 'url', 'https://…')}
        <p className="ty-meta">Use a public HTTPS image URL you choose to share. Your account photo stays private. Photos load from their host and may remain available after you turn your card off.</p>
        <h3 className="ty-section text-[var(--ink)]">Contact details</h3>
        {field('linkedin', 'LinkedIn', 'text', 'linkedin.com/in/… or your handle')}
        {field('instagram', 'Instagram', 'text', 'instagram.com/… or your handle')}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{field('x', 'X handle')}{field('github', 'GitHub handle')}</div>
        {field('website', 'Website', 'url')}{field('email', 'Email to share', 'email')}{field('phone', 'Phone', 'tel')}
        <fieldset disabled={saving} className="space-y-4">
          <legend className="ty-meta mb-3 text-[var(--ink)]">More links</legend>
          {links.map((link, index) => <div key={link.key} className="border border-[var(--rule)] p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block"><span className="ty-meta text-[var(--ink)]">Link label</span>
                <input required maxLength={MAX_CARD_LINK_LABEL} aria-label={`Link ${index + 1} label`} className={FIELD_CLASS} value={link.label}
                  onChange={event => setLinks(current => current.map(item => item.key === link.key ? { ...item, label: event.target.value } : item))} />
              </label>
              <label className="block"><span className="ty-meta text-[var(--ink)]">Link URL</span>
                <input required type="url" maxLength={2048} aria-label={`Link ${index + 1} URL`} className={FIELD_CLASS} value={link.url} placeholder="https://…"
                  onChange={event => setLinks(current => current.map(item => item.key === link.key ? { ...item, url: event.target.value } : item))} />
              </label>
            </div>
            <Button type="button" tone="quiet" className="mt-3 min-h-11" aria-label={`Remove link ${index + 1}`}
              onClick={() => setLinks(current => current.filter(item => item.key !== link.key))}>Remove</Button>
          </div>)}
          <Button type="button" tone="quiet" disabled={saving || links.length >= MAX_CARD_LINKS} className="min-h-11"
            onClick={() => setLinks(current => current.length >= MAX_CARD_LINKS ? current : [...current, { key: crypto.randomUUID(), label: '', url: '' }])}>Add another link</Button>
          {links.length >= MAX_CARD_LINKS && <p className="ty-meta">You can share up to {MAX_CARD_LINKS} named links.</p>}
        </fieldset>
        <label className="flex min-h-11 items-center justify-between gap-4 bg-[var(--paper)] p-4">
          <span className="ty-meta text-[var(--ink)]">Show my phone number<span className="mt-1 block font-normal text-[var(--ink-2)]">A card link can be forwarded.</span></span>
          <span className="toggle-wrap shrink-0"><input type="checkbox" aria-label="Show my phone number" checked={card.revealPhone} disabled={saving}
            onChange={event => void patch({ revealPhone: event.target.checked }, 'Phone visibility saved.')} /><span className="toggle-track" /></span>
        </label>
        <details>
          <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-[var(--ink)]">Preview contact links</summary>
          <CardLinks card={basePreview} />
        </details>
        <Button type="submit" disabled={saving} className="min-h-11">{saving ? 'Saving…' : 'Save base card'}</Button>
      </form>

      <div className="mt-6 space-y-4 border-t border-[var(--rule)] pt-5">
        <h3 className="ty-section text-[var(--ink)]">Sharing</h3>
        <GuestRepliesToggle enabled={!!card.allowGuestReplies} busy={saving}
          onChange={allowGuestReplies => void patch({ allowGuestReplies }, allowGuestReplies ? 'Guest replies on.' : 'Guest replies off.')} />
        {card.url && <div className="flex flex-col items-center gap-4 bg-[var(--paper)] p-4 sm:flex-row">
          <QrCode value={card.url} size={132} ariaLabel="Your stable card QR code" />
          <div className="min-w-0 flex-1"><code className="block break-all text-[11px] text-[var(--ink-2)]">{card.url}</code>
            <div className="mt-3 flex flex-wrap gap-2">
              <ButtonLink href="/card" tone="primary" className="min-h-11">Show my QR</ButtonLink>
              <Button tone="quiet" onClick={copyLink} className="min-h-11">Copy link</Button>
              <Button tone="quiet" onClick={() => void downloadQrPng(card.url!, 'pulseblr-card.png').catch(() => setStatus({ tone: 'error', text: 'Could not save the image. Try a screenshot.' }))} className="min-h-11">Save image</Button>
            </div>
          </div>
        </div>}
        {card.enabled && active && <p className="ty-meta">This QR always shows your base card. Share the separate code for {active.folderName} below.</p>}
      </div>

      <div className="mt-6 border-t border-[var(--rule)] pt-5">
        <h3 className="ty-section text-[var(--ink)]">At an event</h3>
        <p className="ty-meta mt-1">Choose a different photo and bio for an event. Each published event has its own sharing code. Making an event active leaves your base card details unchanged. An event name is public only when you type a label and publish.{!card.enabled && ' Publishing an event also turns your base card on; review its details above before sharing.'}</p>
        <Button tone="quiet" disabled={saving} className="mt-3 min-h-11" onClick={() => setNewEventOpen(current => !current)}>{newEventOpen ? 'Close new event' : 'New event'}</Button>
        {newEventOpen && <form className="mt-4 space-y-4 border border-[var(--rule)] p-4" onSubmit={event => { event.preventDefault(); void createEvent(); }}>
          <label className="block"><span className="ty-meta text-[var(--ink)]">Private event name</span><input required maxLength={120} disabled={saving} className={FIELD_CLASS} value={newEvent.name} onChange={event => setNewEvent(current => ({ ...current, name: event.target.value }))} /></label>
          <label className="block"><span className="ty-meta text-[var(--ink)]">Event date (optional)</span><input type="date" disabled={saving} className={FIELD_CLASS} value={newEvent.date} onChange={event => setNewEvent(current => ({ ...current, date: event.target.value }))} /></label>
          <BioInput label="New event bio" value={newEvent.headline} disabled={saving} onChange={value => setNewEvent(current => ({ ...current, headline: value }))} />
          {(['photoUrl', 'eventLabel'] as const).map(key => <label key={key} className="block"><span className="ty-meta text-[var(--ink)]">{key === 'photoUrl' ? 'New event photo URL' : 'New public event label (optional)'}</span><input type={key === 'photoUrl' ? 'url' : 'text'} disabled={saving} className={FIELD_CLASS} value={newEvent[key]} onChange={event => setNewEvent(current => ({ ...current, [key]: event.target.value }))} /></label>)}
          <p className="ty-meta">Creating an event keeps it private. Preview and publish its introduction separately.</p>
          <Button type="submit" disabled={saving} className="min-h-11">Create event preview</Button>
        </form>}
        <label className="mt-4 block"><span className="ty-meta text-[var(--ink)]">Preview a presentation</span>
          <select className={FIELD_CLASS} value={selectedId} disabled={saving} onChange={event => {
            setSelectedId(event.target.value);
            setEventDraft(presentationDraft(card.presentations?.find(item => item.folderId === event.target.value)));
          }}>
            <option value="">Base card</option>
            {card.presentations?.map(item => <option key={item.folderId} value={item.folderId} disabled={item.archived}>{item.folderName}{item.archived ? ' (archived)' : ''}</option>)}
          </select>
        </label>
        {!card.presentations?.some(item => !item.archived) && <p className="ty-meta mt-3">Create an event above to prepare its introduction.</p>}
        {selected && <div className="mt-4 space-y-4">
          <BioInput label="Event bio" value={eventDraft.headline} disabled={saving || selected.archived} placeholder="Leave blank to use your base card" onChange={value => setEventDraft(current => ({ ...current, headline: value }))} />
          {(['photoUrl', 'eventLabel'] as const).map(key => <label key={key} className="block">
            <span className="ty-meta text-[var(--ink)]">{key === 'photoUrl' ? 'Event photo URL' : 'Public event label (optional)'}</span>
            <input className={FIELD_CLASS} type={key === 'photoUrl' ? 'url' : 'text'} value={eventDraft[key]} disabled={saving || selected.archived}
              placeholder={key === 'eventLabel' ? 'Leave blank to keep the event private' : 'Leave blank to use your base card'}
              onChange={event => setEventDraft(current => ({ ...current, [key]: event.target.value }))} />
          </label>)}
          <p className="ty-meta">The folder name above is private. Only a published label entered here is shared.</p>
        </div>}
        {eventPreview && <div className="mt-5" aria-label="Card preview">
          <p className="ty-meta mb-3">Preview before publishing</p>
          <div className={styles.stock}><CardIdentity card={eventPreview} compact /></div>
          <CardLinks card={eventPreview} />
        </div>}
        <div className="mt-4 flex flex-wrap gap-2">
          {selected ? <>
            <Button disabled={saving || selected.archived} className="min-h-11" onClick={() => void patch({ presentation: { folderId: selected.folderId, ...eventDraft, enabled: true }, enabled: true }, 'Event presentation published. Its sharing code is ready.')}>{card.enabled ? 'Publish event code' : 'Turn card on and publish event'}</Button>
            <Button tone="quiet" disabled={saving || selected.archived} className="min-h-11" onClick={() => void patch({ presentation: { folderId: selected.folderId, ...eventDraft, enabled: true }, activeFolderId: selected.folderId, enabled: true }, 'Event presentation published and made active. Your base card details are unchanged.')}>{card.enabled ? 'Publish and make active' : 'Turn card on, publish and activate'}</Button>
            {selected.enabled && selected.url && <ButtonLink href={`/card?event=${encodeURIComponent(eventTokenFromCardUrl(selected.url) ?? '')}`} tone="quiet" className="min-h-11">Share event code</ButtonLink>}
            <Button tone="quiet" disabled={saving || selected.archived} className="min-h-11" onClick={() => void patch({ presentation: { folderId: selected.folderId, ...eventDraft, enabled: false } }, 'Event presentation saved privately.')}>Save privately</Button>
            {selected.enabled && <Button tone="quiet" disabled={saving} className="min-h-11" onClick={() => void patch({ presentation: { folderId: selected.folderId, enabled: false } }, 'Event presentation stopped. Your base card is unchanged.')}>Stop event presentation</Button>}
          </> : <Button tone="quiet" disabled={saving || !card.activeFolderId} className="min-h-11" onClick={() => void patch({ activeFolderId: null }, 'Active event cleared. Your base card is unchanged.')}>Clear active event</Button>}
        </div>
      </div>
      <div className="mt-6 border-t border-[var(--rule)] pt-4">
        {confirmRotate ? <div className="flex flex-wrap items-center gap-2"><p className="ty-meta w-full text-[var(--live)]">Every code you already printed, saved or shared will stop working.</p>
          <Button tone="quiet" disabled={saving} className="min-h-11 text-[var(--live)]" onClick={() => void patch({ rotate: true }, 'New card link created.')}>Replace my link</Button>
          <Button tone="quiet" disabled={saving} className="min-h-11" onClick={() => setConfirmRotate(false)}>Cancel</Button></div>
          : <Button tone="quiet" disabled={saving} className="min-h-11" onClick={() => setConfirmRotate(true)}>Replace my card link</Button>}
      </div>
    </section>
  );
}
