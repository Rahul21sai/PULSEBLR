'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { CARD_TEXT_LIMIT, parsePrintedCard } from '@/lib/scan/printed-card';
import { readCardPhoto } from '@/lib/scan/read-card-photo';
import type { ParsedPerson } from '@/lib/scan/types';
import { Button } from '../ui';
import styles from './PrintedCard.module.css';

const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heif', 'image/heic', 'image/avif']);

export default function PrintedCardCapture({ onReview, onType }: {
  onReview: (person: ParsedPerson) => void;
  onType: () => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [preview, setPreview] = useState('');
  const pending = useRef<AbortController | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const hintId = useId();

  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  function stopReading() {
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
  }

  async function read(file?: File) {
    if (!file) return;
    stopReading();
    // A failed read must never leave the previous person's text ready to save.
    setText('');
    setPreview('');
    if (!PHOTO_TYPES.has(file.type) || file.size > 20 * 1024 * 1024) {
      setStatus('Choose a photo under 20 MB or paste the text below.');
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setPreview(URL.createObjectURL(file));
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
    setPreview('');
    setText('');
    setStatus('');
    onReview(person);
  }

  return (
    <div className="h-full overflow-y-auto px-5 py-5">
      <div className={styles.capture}>
        <h2>Read a printed card</h2>
        <p id={hintId} className="mt-2 text-sm leading-relaxed text-[var(--ink-2)]">
          Your photo stays on this device. The English text reader downloads on first use.
        </p>
        {preview && (
          // eslint-disable-next-line @next/next/no-img-element
          <img className={styles.preview} src={preview} alt="Card to compare with the text" onError={() => setPreview('')} />
        )}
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
        <label className="mt-4 text-sm font-semibold">
          Card text
          <textarea rows={4} maxLength={CARD_TEXT_LIMIT} value={text} aria-describedby={hintId}
            placeholder="Paste the card text or correct it after scanning."
            onChange={e => { stopReading(); setText(e.target.value); setStatus(''); }}
            autoCapitalize="off" spellCheck={false}
            className="mt-2 block w-full r-touch bg-[var(--paper)] px-3 py-2 text-base font-normal text-[var(--ink)]" />
        </label>
        <p role="status" className="mt-2 text-sm text-[var(--ink-2)] empty:hidden">{status}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button tone="primary" disabled={busy || !text.trim()} onClick={review}>Review details</Button>
          {busy && <Button tone="secondary" onClick={() => { stopReading(); setStatus('Reading cancelled.'); }}>Cancel reading</Button>}
          <Button tone="secondary" onClick={() => { stopReading(); onType(); }}>Enter manually</Button>
        </div>
      </div>
    </div>
  );
}
