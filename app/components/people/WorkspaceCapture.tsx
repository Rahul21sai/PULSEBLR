'use client';

import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import Sheet from '../Sheet';
import { Banner, Button, Skeleton } from '../ui';
import { safeCallbackUrl } from '@/lib/auth-callback-url';
import { captureReturnPath } from '@/lib/people/workspace-context';
import { readCapturePreparation } from '@/lib/people/capture-preparation';

export interface WorkspaceCaptureProps {
  eventContext?: { id: string; title: string } | null;
  returnTo: string;
  folderId?: string;
  mode?: 'qr' | 'type';
  label?: string;
  className?: string;
  ariaLabel?: string;
  /** A custom trigger can open the same preparation flow from outside this component. */
  actionRef?: Ref<{ start: () => void }>;
  tone?: 'primary' | 'quiet';
}

export default function WorkspaceCapture({ eventContext, folderId, returnTo, mode = 'qr', label, className, ariaLabel, actionRef, tone = 'primary' }: WorkspaceCaptureProps) {
  const router = useRouter();
  const { data: session, status } = useSession();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [needsFolder, setNeedsFolder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const epoch = useRef(0);
  const pending = useRef(false);
  const mounted = useRef(true);
  const request = useRef<AbortController | null>(null);
  const destination = safeCallbackUrl(encodeURIComponent(returnTo));
  const cancelRequest = useCallback(() => { epoch.current++; request.current?.abort(); }, []);

  useEffect(() => {
    mounted.current = true;
    pending.current = false;
    const timer = setTimeout(() => { setOpen(false); setBusy(false); setNeedsFolder(false); setError(null); }, 0);
    return () => { clearTimeout(timer); mounted.current = false; cancelRequest(); };
  }, [session?.user?.id, eventContext?.id, cancelRequest]);

  function returnPath() {
    return captureReturnPath(destination, window.location.pathname, window.location.search);
  }

  function close() {
    cancelRequest();
    pending.current = false;
    setBusy(false);
    setOpen(false);
  }

  function capture(folderId?: string) {
    const params = new URLSearchParams({ returnTo: encodeURIComponent(returnPath()) });
    if (folderId) params.set('folderId', folderId);
    if (mode === 'type') params.set('mode', 'type');
    setOpen(false);
    router.push(`/scan?${params}`);
  }

  async function prepare(create = false) {
    if (pending.current) return;
    if (status !== 'authenticated') {
      if (status !== 'loading') router.push(`/login?callbackUrl=${encodeURIComponent(returnPath())}`);
      return;
    }
    if (!eventContext) { capture(folderId); return; }
    pending.current = true;
    const generation = ++epoch.current;
    const controller = new AbortController();
    request.current = controller;
    const timeout = setTimeout(() => controller.abort(), 30000);
    const current = () => mounted.current && epoch.current === generation;
    setOpen(true);
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams({ eventId: eventContext.id });
      const response = await fetch(`/api/folders/for-event${create ? '' : `?${params}`}`, {
        method: create ? 'POST' : 'GET', cache: 'no-store', signal: controller.signal,
        ...(create ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ eventId: eventContext.id, confirm: true }) } : {}),
      });
      if (!current()) return;
      if (response.status === 401) {
        setOpen(false);
        router.push(`/login?callbackUrl=${encodeURIComponent(returnPath())}`);
        return;
      }
      const result = await readCapturePreparation(response.json(), eventContext.id, current);
      if (result.kind === 'stale') return;
      if (!response.ok) throw new Error(response.status === 409 ? 'This event folder is archived. Restore it in Folders before capturing here.' : 'Could not prepare this event. Try again or choose a folder in the scanner.');
      if (result.kind === 'existing') { capture(result.folderId); return; }
      if (create || result.kind !== 'missing') throw new Error('Could not confirm the event folder. Try again.');
      setNeedsFolder(true);
    } catch (failure) {
      if (current()) setError(failure instanceof Error ? failure.message : 'Could not prepare the capture. Try again.');
    } finally {
      clearTimeout(timeout);
      if (current()) { pending.current = false; setBusy(false); }
    }
  }

  useImperativeHandle(actionRef, () => ({ start: () => void prepare() }));

  return <>
    {!actionRef && <Button className={className} aria-label={ariaLabel} tone={tone} onClick={() => void prepare()}
      disabled={status === 'loading'} icon={mode === 'type' ? 'person_add' : 'qr_code_scanner'}>
      {label ?? (mode === 'type' ? 'Add person' : 'Scan')}
    </Button>}
    <Sheet open={open} onClose={close} title={eventContext?.title ?? 'Capture a person'} subtitle="Keep the encounter connected to this event."
      footer={<div className="flex flex-wrap gap-2"><Button tone="quiet" onClick={close}>Cancel</Button>{!busy && <Button onClick={() => void prepare(needsFolder)}>{needsFolder ? 'Create event folder and continue' : 'Retry'}</Button>}</div>}>
      {busy ? <div role="status" aria-label="Preparing capture"><Skeleton className="h-5 w-3/4" /><p className="ty-meta mt-3">Preparing your capture…</p></div> : <>
        {error && <Banner tone="error">{error}</Banner>}
        {needsFolder && <p className="ty-body">Create a private folder for this event to keep its people and conversation notes together.</p>}
        <Link className="mt-4 inline-flex min-h-11 items-center text-[var(--accent)] underline" href={`/scan?${new URLSearchParams({ returnTo: encodeURIComponent(destination), ...(mode === 'type' ? { mode: 'type' } : {}) })}`}>Choose a folder in the scanner</Link>
        <Link className="ml-4 inline-flex min-h-11 items-center text-[var(--accent)] underline" href="/folders">Open Folders</Link>
      </>}
    </Sheet>
  </>;
}
