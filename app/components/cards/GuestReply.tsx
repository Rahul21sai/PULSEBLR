'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { buildPublicCardVCard } from '@/lib/contacts/vcf';
import type { PublicCardDTO } from '@/lib/contacts/types';
import { Button } from '../ui';
import styles from './GuestReply.module.css';

type Props = {
  guestUrl: string;
  contactUrl: string;
  loginUrl: string;
  card: PublicCardDTO;
  reusable?: boolean;
};

function SaveContact({ href, received }: { href: string; received?: PublicCardDTO }) {
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (!received || !link.current) return;
    // A claimed invitation is closed to everyone else. Generate the file locally from
    // the public fields returned to the guest who successfully completed the exchange.
    const file = new Blob([buildPublicCardVCard(received)], { type: 'text/vcard;charset=utf-8' });
    const url = URL.createObjectURL(file);
    link.current.href = url;
    return () => URL.revokeObjectURL(url);
  }, [received]);
  return <a ref={link} href={received ? undefined : href} download="contact.vcf"
    className={`pressable ${styles.download}`} data-received={!!received}>
    <span aria-hidden="true" className="material-symbols-outlined">person_add</span>
    Save to contacts
  </a>;
}

export default function GuestReply({ card, guestUrl, contactUrl, loginUrl, reusable }: Props) {
  const [editing, setEditing] = useState(false);
  const [received, setReceived] = useState<PublicCardDTO>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const requestId = useRef('');
  const heading = useRef<HTMLHeadingElement>(null);
  const canReply = !reusable || card.allowGuestReplies;
  const name = card.displayName;

  useEffect(() => {
    if (received || editing) heading.current?.focus();
  }, [received, editing]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const fields = new FormData(event.currentTarget);
    const value = (key: string) => String(fields.get(key) || '').trim();
    if (!value('name') || !(value('email') || value('phone') || value('linkedin'))) {
      setError('Enter your name and at least one way to reach you.');
      return;
    }
    pending.current = true;
    setError('');
    setBusy(true);
    try {
      // Reuse the key after a lost response. Never put the form fields in a URL or local storage.
      requestId.current ||= crypto.randomUUID();
      const body = {
        name: value('name'), email: value('email') || undefined, phone: value('phone') || undefined,
        linkedin: value('linkedin') || undefined, company: value('company') || undefined,
        role: value('role') || undefined, consent: fields.has('consent'), requestId: requestId.current,
      };
      const response = await fetch(guestUrl, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        cache: 'no-store', referrerPolicy: 'origin', body: JSON.stringify(body),
      });
      const result = await response.json();
      if (response.ok && result.accepted && result.card?.displayName) {
        setReceived(result.card);
      } else if (response.status === 404 || response.status === 410) {
        setError('This link no longer accepts replies. Ask for a new invitation.');
      } else if (response.status === 409) {
        setError('You’re signed in now. Reload this page to use your PulseBLR card.');
      } else if (response.status === 429) {
        setError('Too many attempts. Wait a few minutes and try again.');
      } else if (response.status === 400 && typeof result.error === 'string') {
        setError(result.error);
      } else throw new Error();
    } catch {
      setError('We couldn’t confirm the exchange. Check your connection and try again.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  if (received) return <div className={styles.panel}>
    <h3 ref={heading} tabIndex={-1} className={styles.success}>
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
        <circle cx="12" cy="12" r="10" />
        <path d="m7.6 12 3.1 3.1 5.7-6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      Details sent
    </h3>
    <p role="status">Your details are saved in {received.displayName}’s People list.</p>
    <p>Save their card to your phone. Open the contact file and confirm the save in your contacts app.</p>
    <SaveContact received={received} href={contactUrl} />
  </div>;

  return <div className={styles.panel}>
    {!editing && <>
      {canReply ? <>
        <p>Send your details straight to <strong>{name}</strong> and save their card to your phone.</p>
        <Button full onClick={() => setEditing(true)}>Exchange without signing in</Button>
      </> : <p>To send your details back, ask {name} for a one-time exchange link.</p>}
      <SaveContact href={contactUrl} />
      <Link href={loginUrl} className={styles.login}>{reusable ? 'Sign in to save to People' : 'Sign in to exchange'}</Link>
    </>}
    {editing && <form onSubmit={submit} onChange={() => { if (reusable) requestId.current = ''; }} className={styles.form}>
      <h3 tabIndex={-1} ref={heading}>Your details</h3>
      <p>Share your name and at least one way to reach you. No account is created.</p>
      <fieldset disabled={busy}>
        <label>Your name<input name="name" autoComplete="name" required maxLength={120} /></label>
        <label>Email<input name="email" type="email" autoComplete="email" maxLength={200} /></label>
        <label>Phone<input name="phone" type="tel" autoComplete="tel" maxLength={60} /></label>
        <label>LinkedIn<input name="linkedin" autoCapitalize="none" spellCheck={false} maxLength={500} placeholder="Profile or business card link" /></label>
        <details>
          <summary>Company and role <span>(optional)</span></summary>
          <label>Company<input name="company" autoComplete="organization" maxLength={120} /></label>
          <label>Role<input name="role" autoComplete="organization-title" maxLength={120} /></label>
        </details>
        <label className={styles.consent}><input name="consent" type="checkbox" required />
          <span>I agree to share these details with <strong>{name}</strong> for their private People list.</span>
        </label>
      </fieldset>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <Button type="submit" full disabled={busy}>{busy ? 'Sending…' : 'Send my details'}</Button>
      <div className={styles.secondary}>
        <Button tone="quiet" disabled={busy} onClick={() => { setEditing(false); setError(''); }}>Cancel</Button>
        <a href="/privacy#contacts" target="_blank" rel="noreferrer">How sharing works</a>
      </div>
    </form>}
  </div>;
}
