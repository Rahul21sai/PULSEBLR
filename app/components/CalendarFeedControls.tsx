'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Button, ButtonLink } from './ui';

interface CalendarFeed {
  enabled: boolean;
  url: string | null;
  webcalUrl: string | null;
  lastPolledAt: string | null;
}

const PROVIDERS = ['Google', 'Outlook', 'Apple'] as const;
type Provider = (typeof PROVIDERS)[number];

export default function CalendarFeedControls({ ownerId }: { ownerId: string }) {
  const [feed, setFeed] = useState<CalendarFeed | null>(null);
  const [reload, setReload] = useState(0);
  const [loadingError, setLoadingError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [provider, setProvider] = useState<Provider>('Google');
  const [showUrl, setShowUrl] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const urlInput = useRef<HTMLInputElement>(null);
  const urlId = useId();

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch('/api/me/calendar-feed', {
          signal: controller.signal, cache: 'no-store', headers: { 'X-PulseBLR-Owner': ownerId },
        });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setFeed(data.feed);
      } catch {
        if (!controller.signal.aborted) setLoadingError(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [ownerId, reload]);

  useEffect(() => {
    if (showUrl) {
      urlInput.current?.focus();
      urlInput.current?.select();
    }
  }, [showUrl]);

  async function change(body: { enabled: boolean } | { rotate: true }, success: string) {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/me/calendar-feed', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-PulseBLR-Owner': ownerId },
        body: JSON.stringify(body),
        cache: 'no-store',
      });
      if (!response.ok) {
        if (response.status === 401 || response.status === 412) {
          setFeed(null);
          setLoadingError(true);
        }
        throw new Error();
      }
      const data = await response.json();
      setFeed(data.feed);
      setShowUrl(false);
      setConfirmRotate(false);
      setMessage(success);
    } catch {
      setMessage('Could not update your calendar link. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!feed?.url) return;
    try {
      await navigator.clipboard.writeText(feed.url);
      setMessage('Private link copied.');
    } catch {
      setShowUrl(true);
      urlInput.current?.focus();
      urlInput.current?.select();
      setMessage('Select and copy the private link below.');
    }
  }

  if (loadingError) {
    return (
      <div className="space-y-3">
        <p role="status" className="text-sm text-[var(--ink-2)]">Could not load your calendar subscription.</p>
        <Button tone="secondary" size="sm" onClick={() => { setLoadingError(false); setReload(n => n + 1); }}>
          Try again
        </Button>
      </div>
    );
  }
  if (!feed) {
    return <p className="text-sm text-[var(--ink-2)]" role="status">Loading your calendar subscription…</p>;
  }

  return (
    <div className="space-y-4 text-sm leading-relaxed text-[var(--ink-2)]">
      <p>
        Your calendar app checks PulseBLR for updates to your saved events. Make changes in your Tracker.
      </p>
      {!feed.enabled ? (
        <div className="rounded-[var(--r-flat)] border border-[var(--rule)] bg-[var(--paper)] p-4">
          <p className="mb-3">
            Enable a private link for Google Calendar, Outlook or Apple Calendar. Anyone with it can read the events in your feed, including private events you save.
          </p>
          <Button size="sm" disabled={busy} onClick={() => void change({ enabled: true }, 'Your link is ready. Choose a calendar below.')}>
            {busy ? 'Enabling…' : 'Enable private link'}
          </Button>
        </div>
      ) : (
        <>
          <div role="group" aria-label="Calendar provider" className="grid grid-cols-3 gap-1 rounded-[var(--r-touch)] bg-[var(--paper)] p-1">
            {PROVIDERS.map(name => (
              <button key={name} type="button" aria-pressed={provider === name}
                className={'min-h-11 rounded-[var(--r-touch)] px-2 text-sm font-semibold ' + (provider === name
                  ? 'bg-[var(--surface)] text-[var(--accent)] shadow-[inset_0_0_0_1px_var(--control-border)]'
                  : 'text-[var(--ink-2)] hover:text-[var(--ink)]')}
                onClick={() => { setProvider(name); setMessage(''); }}
              >{name}</button>
            ))}
          </div>

          <div className="rounded-[var(--r-flat)] border border-[var(--rule)] p-4">
            {provider === 'Google' && (
              <p>On a computer, copy your link and open Google Calendar below. Paste it into <strong>From URL</strong>, then select <strong>Add calendar</strong>. Your subscription will also be available on your phone.</p>
            )}
            {provider === 'Outlook' && (
              <p>Copy your link and open Outlook in a browser. Choose <strong>Add calendar</strong>, then <strong>Subscribe from web</strong>. Paste the link, name your calendar and select <strong>Import</strong>.</p>
            )}
            {provider === 'Apple' && (
              <p>Open Apple Calendar below and confirm the subscription. You can also copy the link into your calendar app’s subscription settings.</p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {provider === 'Apple' && feed.webcalUrl && (
                <a href={feed.webcalUrl} rel="noreferrer" className="r-touch inline-flex min-h-11 items-center justify-center bg-[var(--accent)] px-4 text-[13px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]">
                  Open Apple Calendar
                </a>
              )}
              <Button size="sm" icon="content_copy" tone={provider === 'Apple' ? 'secondary' : 'primary'} onClick={() => void copy()}>
                {message === 'Private link copied.' ? 'Link copied' : 'Copy private link'}
              </Button>
              {provider === 'Google' &&
                <ButtonLink size="sm" tone="secondary" href="https://calendar.google.com/calendar/u/0/r/settings/addbyurl" external>Open Google Calendar</ButtonLink>}
              {provider === 'Outlook' && <>
                <ButtonLink size="sm" tone="secondary" href="https://outlook.live.com/calendar/" external>Outlook.com</ButtonLink>
                <ButtonLink size="sm" tone="secondary" href="https://outlook.office.com/calendar/" external>Work or school</ButtonLink>
              </>}
            </div>
            <button type="button" className="mt-1 min-h-11 text-[13px] font-semibold text-[var(--accent)] hover:underline"
              aria-expanded={showUrl} onClick={() => setShowUrl(!showUrl)}>{showUrl ? 'Hide private link' : 'Show private link'}</button>
            {showUrl && feed.url && (
              <div>
                <label htmlFor={urlId} className="sr-only">Private calendar URL</label>
                <input id={urlId} ref={urlInput} readOnly value={feed.url} spellCheck={false} onFocus={e => e.currentTarget.select()}
                  className="r-touch min-h-11 w-full border border-[var(--control-border)] bg-[var(--paper)] px-3 text-sm text-[var(--ink)]" />
              </div>
            )}
          </div>
          <p className="text-[13px]">
            {feed.lastPolledAt ? <>Last calendar request <time dateTime={feed.lastPolledAt}>{new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(feed.lastPolledAt))} IST</time>.</> : 'Waiting for the first calendar request.'}
            {' '}Refresh times depend on the provider and can exceed a day.
          </p>
        </>
      )}
      <details className="text-[13px]">
        <summary className="min-h-11 cursor-pointer content-center font-semibold text-[var(--ink)]">Which events are included?</summary>
        <div className="space-y-2 pb-2">
          <p>Your subscription includes active Tracker events from the past month through the next year. Events marked Attended, Skipped or Rejected drop out.</p>
          {feed.enabled && <p>Anyone with the link can read these events, including private events you save. Keep the link between you and your calendar app.</p>}
          <p>For a one-time copy of a single event, choose <strong>Add to calendar</strong> on its event page. For alerts, use your calendar’s notification settings or PulseBLR reminder emails.</p>
        </div>
      </details>
      {(feed.enabled || feed.url) && (
        <div className="border-t border-[var(--rule)] pt-2">
          {confirmRotate ? (
            <>
              <p className="my-2 text-[13px]">Replacing the link stops updates for every calendar using it. Subscribe again with the new link on each calendar.</p>
              <div className="flex flex-wrap gap-2">
                <Button tone="danger" size="sm" disabled={busy} onClick={() => void change({ rotate: true }, 'Link replaced. Subscribe again with your new link.')}>Replace link</Button>
                <Button tone="quiet" size="sm" disabled={busy} onClick={() => setConfirmRotate(false)}>Cancel</Button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap gap-x-5">
              {feed.enabled && <button type="button" disabled={busy} className="min-h-11 text-[13px] font-semibold text-[var(--ink-2)] hover:underline" onClick={() => void change({ enabled: false }, 'Updates paused. Enable the link to resume.')}>Pause updates</button>}
              <button type="button" disabled={busy} className="min-h-11 text-[13px] font-semibold text-[var(--ink-2)] hover:underline" onClick={() => { setConfirmRotate(true); setMessage(''); }}>Replace private link</button>
            </div>
          )}
        </div>
      )}
      <p role="status" aria-live="polite" className="empty:hidden text-[13px] font-medium text-[var(--accent)]">{message}</p>
    </div>
  );
}
