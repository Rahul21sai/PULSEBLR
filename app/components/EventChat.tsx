'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { currentPageTarget, loginHref } from '@/lib/auth-callback-url';
import type { FeedEvent } from '@/lib/event-types';
import { failureLead, fetchJson, type ReadFailure } from '@/lib/fetch-result';
import { dayLabelIST, locationLabel, timeIST } from '@/lib/format';
import Logo from './Logo';
import { useModalDialog } from './useModalDialog';
import styles from './EventChat.module.css';

type Match = Pick<FeedEvent, '_id' | 'title' | 'startDateTime' | 'endDateTime' | 'venue' | 'area' | 'dateOnlyStart'>;
type Answer = { reply: string; events: Match[]; suggestions: string[] };
type Turn = { question: string; answer: Answer; id: number };

const examples = ['Free AI workshops', 'Events this weekend', 'Meetups in Indiranagar'];
const maxLength = 240;
const maxTurns = 10;

function isAnswer(data: Answer | null): data is Answer {
  return typeof data?.reply === 'string' && !!data.reply.trim()
    && Array.isArray(data.suggestions) && data.suggestions.every(text => typeof text === 'string')
    && Array.isArray(data.events) && data.events.every(event =>
      typeof event?._id === 'string' && !!event._id && typeof event.title === 'string'
      && typeof event.startDateTime === 'string' && Number.isFinite(Date.parse(event.startDateTime))
      && (event.venue == null || typeof event.venue === 'string')
      && (event.area == null || typeof event.area === 'string'));
}

function Result({ event, onNavigate }: { event: Match; onNavigate: () => void }) {
  return (
    <Link href={'/events/' + encodeURIComponent(event._id)} prefetch={false} onNavigate={onNavigate}
      className={styles.result}>
      <time dateTime={event.startDateTime}>
        {dayLabelIST(event.startDateTime)}{!event.dateOnlyStart && ' · ' + timeIST(event.startDateTime) + ' IST'}
      </time>
      <strong>{event.title}</strong>
      {(event.venue || event.area) && <span>{locationLabel(event)}</span>}
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
    </Link>
  );
}

export default function EventChat() {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const conversation = useRef<HTMLDivElement>(null);
  const latest = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState('');
  const [failure, setFailure] = useState<ReadFailure | null>(null);
  const last = turns.at(-1);
  const signedOut = failure === 'signed-out';
  const close = () => setOpen(false);

  useModalDialog(panel, open, close);

  useEffect(() => {
    if (!open) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Keep the composer above mobile keyboards that only shrink the visual viewport.
    const viewport = window.visualViewport;
    function resize() {
      if (!viewport || !frame.current) return;
      frame.current.style.height = viewport.height + 'px';
      frame.current.style.top = viewport.offsetTop + 'px';
    }
    resize();
    viewport?.addEventListener('resize', resize);
    viewport?.addEventListener('scroll', resize);
    return () => {
      document.body.style.overflow = overflow;
      viewport?.removeEventListener('resize', resize);
      viewport?.removeEventListener('scroll', resize);
    };
  }, [open]);

  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, []);
  useEffect(() => {
    // Only move the conversation. Scrolling the whole dialog can push the
    // title and close button offscreen when a reply is taller than the panel.
    const list = conversation.current;
    const turn = latest.current;
    if (open && list && turn) list.scrollTop = turn.offsetTop;
  }, [open, last, pending, failure]);

  function reset() {
    request.current?.abort();
    request.current = null;
    setTurns([]);
    setPending('');
    setFailure(null);
    setDraft('');
    input.current?.focus();
  }

  async function ask(value: string) {
    const question = value.trim();
    if (!question || question.length > maxLength || request.current || signedOut) return;
    // Buttons inside the suggestion list unmount as soon as a question is sent.
    if (window.matchMedia('(pointer: fine)').matches) input.current?.focus();
    const controller = new AbortController();
    request.current = controller;
    setPending(question);
    setDraft('');
    setFailure(null);
    const timer = window.setTimeout(() => controller.abort(), 20000);
    const result = await fetchJson<Answer>('/api/events/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [...turns.map(turn => turn.question), question].slice(-maxTurns) }),
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    // Reset may already have started another search.
    if (request.current !== controller) return;
    request.current = null;
    setPending('');
    if (result.kind === 'ok' && isAnswer(result.data)) {
      const turn = { id: (last?.id ?? 0) + 1, question, answer: result.data };
      setTurns([...turns, turn].slice(-maxTurns));
    } else {
      setDraft(question);
      setFailure(result.kind === 'failed' ? result.failure : result.kind === 'aborted' ? 'unreachable' : 'error');
    }
  }

  return (
    <>
      <button type="button" className={styles.trigger} aria-label="Ask Pulse" title="Ask Pulse"
        aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={event => { event.currentTarget.focus({ preventScroll: true }); setOpen(true); }}>
        <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
          <path d="M10 25H7a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4h18a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4h-8l-7 4z" />
          <svg x="6" y="5" width="20" height="20"><Logo /></svg>
        </svg>
        <span>Ask Pulse</span>
      </button>
      {open && createPortal(
        <div className={styles.frame} ref={frame}>
          <button className={styles.backdrop} aria-hidden="true" tabIndex={-1} type="button" onClick={close} />
          <div className={styles.panel} role="dialog" aria-modal="true" aria-labelledby={id + '-title'} id={id} ref={panel}>
            <div className={styles.header}>
              <Logo className={styles.mark} />
              <h2 id={id + '-title'}>Ask Pulse</h2>
              {(last || pending || failure || draft) && (
                <button type="button" onClick={reset} aria-label="Reset chat" className={styles.reset}>Reset</button>
              )}
              <button type="button" aria-label="Close chat" className={styles.close} onClick={close}>
                <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
            </div>
            <div className={styles.body} ref={conversation}>
              {!last && !pending && !failure && (
                <div className={styles.intro}>
                  <h3>What would you like to attend?</h3>
                  <p>Find Bengaluru tech events by topic, date or neighbourhood. Ask a follow-up to narrow the list.</p>
                </div>
              )}
              <div role="log" aria-label="Event search conversation" aria-relevant="additions">
                {turns.map(turn => (
                  <div key={turn.id} ref={turn === last && !pending && !failure ? latest : undefined} className={styles.turn}>
                    <p className={styles.question}><span className="sr-only">You asked </span>{turn.question}</p>
                    <p>{turn.answer.reply}</p>
                    {turn.answer.events.map(event => <Result key={event._id} event={event} onNavigate={close} />)}
                  </div>
                ))}
              </div>
              {pending && (
                <div className={styles.turn} ref={latest}>
                  <p className={styles.question}>{pending}</p>
                  <p role="status">Searching events…</p>
                  <div className={'skeleton ' + styles.loading} />
                </div>
              )}
              {failure && (
                <div className={styles.turn} ref={latest}>
                  <p role="alert">{failureLead(failure)} {signedOut ? 'Sign in to ask Pulse again.' : 'Try your search again.'}</p>
                  {signedOut && <Link className={styles.login} href={loginHref(currentPageTarget(window.location))}>Sign in</Link>}
                </div>
              )}
              {!pending && !failure && (
                <div className={styles.suggestions}>
                  {(last?.answer.suggestions ?? examples).map(suggestion => (
                    <button type="button" key={suggestion} onClick={() => ask(suggestion)}>{suggestion}</button>
                  ))}
                </div>
              )}
            </div>
            {!signedOut && (
              <form className={styles.composer} onSubmit={event => { event.preventDefault(); void ask(draft); }}>
                <div>
                  <input ref={input} value={draft} aria-label="Ask about events" autoComplete="off" enterKeyHint="send"
                    readOnly={!!pending} maxLength={maxLength} onChange={event => setDraft(event.target.value)}
                    placeholder={last ? 'Refine your search…' : 'Ask about events…'} />
                  <button type="submit" aria-label="Send question" disabled={!!pending || !draft.trim()}>
                    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M12 19V5m-6 6 6-6 6 6" />
                    </svg>
                  </button>
                </div>
                {draft.length >= maxLength - 20 && <small role="status">{maxLength - draft.length} characters left</small>}
              </form>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
