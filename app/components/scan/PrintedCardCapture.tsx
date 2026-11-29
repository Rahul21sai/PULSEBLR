'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { CARD_TEXT_LIMIT, parsePrintedCard } from '@/lib/scan/printed-card';
import { readCardPhoto } from '@/lib/scan/read-card-photo';
import type { ParsedPerson } from '@/lib/scan/types';
import { Button } from '../ui';

const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heif', 'image/heic', 'image/avif']);

export default function PrintedCardCapture({ onReview, onType }: {
  onReview: (person: ParsedPerson) => void;
  onType: () => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const pending = useRef<AbortController | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const hintId = useId();

  useEffect(() => () => pending.current?.abort(), []);

  function stopReading() {
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
  }

  async function read(file?: File) {
    if (!file) return;
    stopReading();
    if (!PHOTO_TYPES.has(file.type) || file.size > 20 * 1024 * 1024) {
      setStatus('Choose a photo under 20 MB or paste the text below.');
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setStatus('Preparing the text reader…');
    const timeout = window.setTimeout(() => {
      if (pending.current !== controller) return;
      stopReading();
      setStatus('Reading timed out. Try another photo or paste the card text.');
    }, 90000);
    try {
      const result = await readCardPhoto(file, controller.signal, value => {
        if (!controller.signal.aborted) setStatus('Reading card… ' + Math.floor(value * 10) * 10 + '%');
      });
      if (controller.signal.aborted) return;
      if (result) setText(result.slice(0, CARD_TEXT_LIMIT));
      setStatus(result ? 'Card text is ready to review.' : 'No readable text found. Try a clearer photo or paste the text below.');
    } catch {
      if (!controller.signal.aborted) setStatus('Could not read this photo. Check your connection for the first download, try a clear JPEG, or paste the text.');
    } finally {
      window.clearTimeout(timeout);
      if (pending.current === controller && !controller.signal.aborted) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  function review() {
    const person = parsePrintedCard(text);
    if (!Object.keys(person).length) {
      setStatus('Add a line starting with “Name:” or enter their details manually.');
      return;
    }
    stopReading();
    setText('');
    setStatus('');
    onReview(person);
  }

  return (
    <div className="h-full overflow-y-auto px-5 py-5">
      <div className="mx-auto flex min-h-full max-w-md flex-col justify-center">
        <h2 className="text-lg font-semibold text-white">Read a printed card</h2>
        <p id={hintId} className="mt-1 text-sm leading-relaxed text-white/75">
          Take a clear photo or paste the card text. The English reader downloads on first use. Your photo stays on this device.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <input type="file" hidden ref={camera} capture="environment" accept="image/*" onChange={e => {
            void read(e.target.files?.[0]); e.target.value = '';
          }} />
          <input type="file" hidden ref={gallery} accept="image/*" onChange={e => {
            void read(e.target.files?.[0]); e.target.value = '';
          }} />
          <Button tone="secondary" disabled={busy} onClick={() => camera.current?.click()}>Take photo</Button>
          <Button tone="secondary" disabled={busy} onClick={() => gallery.current?.click()}>Choose photo</Button>
        </div>
        <label className="mt-4 text-sm font-semibold text-white">
          Card text
          <textarea rows={4} maxLength={CARD_TEXT_LIMIT} value={text} aria-describedby={hintId}
            onChange={e => { stopReading(); setText(e.target.value); setStatus(''); }}
            autoCapitalize="off" spellCheck={false}
            className="mt-2 block w-full r-touch bg-[var(--surface)] px-3 py-2 text-base font-normal text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white" />
        </label>
        <p role="status" className="mt-2 text-sm text-white/80 empty:hidden">{status}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button tone="primary" disabled={busy || !text.trim()} onClick={review}>Review details</Button>
          {busy && <Button tone="secondary" onClick={() => { stopReading(); setStatus('Reading cancelled.'); }}>Cancel reading</Button>}
          <Button tone="secondary" onClick={() => { stopReading(); onType(); }}>Enter manually</Button>
        </div>
      </div>
    </div>
  );
}
