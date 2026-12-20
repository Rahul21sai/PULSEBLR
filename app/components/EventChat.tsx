'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { currentPageTarget, loginHref } from '@/lib/auth-callback-url';
import type { FeedEvent } from '@/lib/event-types';
import type { ChatIntent } from '@/lib/events/event-chat';
import { failureLead, fetchJson, type ReadFailure } from '@/lib/fetch-result';
import { dayKeyIST, dayLabelIST, locationLabel, shortDateIST, timeIST } from '@/lib/format';
import Logo from './Logo';
import { useModalDialog } from './useModalDialog';
import styles from './EventChat.module.css';

type Match = Pick<FeedEvent, '_id' | 'title' | 'startDateTime' | 'endDateTime' | 'venue' | 'area' | 'dateOnlyStart'>;
type Answer = {
  reply: string; events: Match[]; suggestions: string[];
  mode?: 'local' | 'claude' | 'fallback'; intent?: ChatIntent | null;
};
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
      && (event.endDateTime == null || (typeof event.endDateTime === 'string' && Number.isFinite(Date.parse(event.endDateTime))))
      && (event.venue == null || typeof event.venue === 'string')
      && (event.area == null || typeof event.area === 'string'));
}

function Result({ event, onNavigate }: { event: Match; onNavigate: () => void }) {
  return (
    <Link href={'/events/' + encodeURIComponent(event._id)} prefetch={false} onNavigate={onNavigate}
      className={styles.result}>
      <time dateTime={event.startDateTime}>
        {dayLabelIST(event.startDateTime)}
        {event.endDateTime && dayKeyIST(event.endDateTime) !== dayKeyIST(event.startDateTime) && ' – ' + shortDateIST(event.endDateTime)}
        {!event.dateOnlyStart && ' · ' + timeIST(event.startDateTime) + ' IST'}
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
  const [ai, setAi] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState('');
  const [failure, setFailure] = useState<ReadFailure | 'claude-unavailable' | null>(null);
  const last = turns.at(-1);
  const signedOut = failure === 'signed-out';
  const close = () => { setAi(false); setOpen(false); };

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
    setAi(false);
    setTurns([]);
    setPending('');
    setFailure(null);
    setDraft('');
    input.current?.focus();
  }

  async function ask(value: string, useClaude = ai) {
    const question = value.trim();
    if (!question || question.length > maxLength || request.current || signedOut) return;
    // Buttons inside the suggestion list unmount as soon as a question is sent.
    if (window.matchMedia('(pointer: fine)').matches) input.current?.focus();
    const controller = new AbortController();
    request.current = controller;
    setPending(question);
    setDraft('');
    setFailure(null);
    // Allow for authentication, database reads and transit around the 20s model budget.
    const timer = window.setTimeout(() => controller.abort(), 35_000);
    const history = turns.slice(1 - maxTurns);
    const result = await fetchJson<Answer | { mode: 'unavailable' }>('/api/events/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ai: useClaude, allowFallback: useClaude ? false : undefined,
        messages: [...history.map(turn => turn.question), question],
        intents: history.map(turn => turn.answer.intent ?? null),
      }),
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    // Reset may already have started another search.
    if (request.current !== controller) return;
    request.current = null;
    setPending('');
    const answer = result.kind === 'ok' ? result.data : null;
    // Older deployments may still include fallback results. Keep them out of the conversation.
    if (answer?.mode === 'unavailable' || (useClaude && answer?.mode === 'fallback')) {
      setDraft(value);
      setFailure('claude-unavailable');
    } else if (isAnswer(answer)) {
      const turn = { id: (last?.id ?? 0) + 1, question, answer };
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
                  <p>Search open Bengaluru tech events by topic, date or neighbourhood. Try “Free only” to narrow the list.</p>
                </div>
              )}
              <div role="log" aria-label="Event search conversation" aria-relevant="additions">
                {turns.map(turn => (
                  <div key={turn.id} ref={turn === last && !pending && !failure ? latest : undefined} className={styles.turn}>
                    <p className={styles.question}><span className="sr-only">You asked </span>{turn.question}</p>
                    {turn.answer.mode === 'claude' && <small className={styles.source}>Filters suggested by Claude</small>}
                    {turn.answer.mode === 'fallback' && <small className={styles.source}>Using standard search for this question.</small>}
                    {turn.answer.mode === 'local' && <small className={styles.source}>Answered locally by PulseBLR</small>}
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
                  {failure === 'claude-unavailable' ? (
                    <>
                      <p role="alert">Claude couldn’t answer this question. Your draft is still here.</p>
                      <div className={styles.suggestions}>
                        {ai && (
                          <button type="button" disabled={!draft.trim()} onClick={() => ask(draft)}>Retry with Claude</button>
                        )}
                        <button type="button" disabled={!draft.trim()} onClick={() => ask(draft, false)}>
                          Use standard search once
                        </button>
                      </div>
                    </>
                  ) : (
                    <p role="alert">{failureLead(failure)} {signedOut ? 'Sign in to ask Pulse again.' : 'Try your search again.'}</p>
                  )}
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
                <label className={styles.optIn}>
                  <input type="checkbox" checked={ai} disabled={!!pending}
                    onChange={event => setAi(event.target.checked)} aria-describedby={id + '-privacy'} />
                  <span>
                    <strong>Use Claude for this chat</strong>
                    <span id={id + '-privacy'}>Each new question may go to a third-party AI service. Leave out personal details.</span>
                  </span>
                </label>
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
