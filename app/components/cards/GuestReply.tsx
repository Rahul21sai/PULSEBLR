'use client';

import { useState, type FormEvent } from 'react';
import { buildVCard } from '@/lib/contacts/vcf';
import QrCode from '../QrCode';
import { Button } from '../ui';

const field = 'mt-1 min-h-11 w-full rounded-[var(--r-touch)] border border-[var(--rule)] bg-[var(--paper)] px-3 text-base text-[var(--ink)]';

/** A guest can hand back a contact without publishing a profile or writing to
 * the issuer's account. Only a scan and confirmation on their phone saves it. */
export default function GuestReply() {
  const [mode, setMode] = useState<'closed' | 'edit' | 'show'>('closed');
  const [qr, setQr] = useState('');
  const [error, setError] = useState('');

  function show(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get('name') || '').trim();
    const email = String(fields.get('email') || '').trim();
    const phone = String(fields.get('phone') || '').trim();
    if (!name || (!email && !phone)) {
      setError('Enter your name and at least one way to reach you.');
      return;
    }
    setError('');
    setQr(buildVCard({ name, email, phone }));
    setMode('show');
  }

  function clear() {
    setMode('closed');
    setQr('');
    setError('');
  }

  if (mode === 'closed') return (
    <Button full tone="secondary" icon="qr_code" onClick={() => setMode('edit')}>Share back without signing in</Button>
  );
  return <div className="space-y-3">
    <form hidden={mode !== 'edit'} className="space-y-3" onSubmit={show}>
      <p className="ty-meta">Make a QR code on this device. Anyone who scans it can save these details. PulseBLR won’t create an account.</p>
      <label className="block text-sm font-semibold">Your name
        <input className={field} name="name" autoComplete="name" required maxLength={80} />
      </label>
      <label className="block text-sm font-semibold">Email
        <input className={field} name="email" type="email" autoComplete="email" maxLength={128} />
      </label>
      <label className="block text-sm font-semibold">Phone
        <input className={field} name="phone" type="tel" autoComplete="tel" maxLength={32} />
      </label>
      <p className="ty-meta">Include an email or phone number, or both.</p>
      {error && <p role="alert" className="ty-meta text-[var(--live)]">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit">Show my QR code</Button>
        <Button tone="quiet" onClick={clear}>Cancel</Button>
      </div>
    </form>
    {mode === 'show' && <div className="grid justify-items-center gap-3 text-center">
      <p className="ty-meta" role="status">Ask them to open People → Scan a card and save your details.</p>
      <QrCode value={qr} size={288} ariaLabel="Your reply contact QR code" />
      <div className="flex flex-wrap gap-2">
        <Button onClick={clear}>Done and clear</Button>
        <Button tone="quiet" onClick={() => { setQr(''); setMode('edit'); }}>Edit details</Button>
      </div>
    </div>}
  </div>;
}
