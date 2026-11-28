'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FolderDTO } from '@/lib/contacts/types';
import { newClientId, saveFolder } from '@/lib/scan/outbox';
import { Banner, Button, Skeleton } from '../ui';

export function useFolderChoices() {
  const [folders, setFolders] = useState<FolderDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/folders', {
        cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
      });
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (!Array.isArray(data?.folders)) throw new Error();
      if (!controller.signal.aborted) setFolders(data.folders);
    } catch {
      if (!controller.signal.aborted) setError('Could not load your folders. Check your connection and try again.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => { clearTimeout(timer); request.current?.abort(); };
  }, [load]);

  const include = useCallback((folder: FolderDTO) => {
    setFolders(current => [folder, ...current.filter(item => item._id !== folder._id)]);
  }, []);
  return { folders, loading, error, load, include };
}

export default function FolderPicker({
  folders, loading, error, onRetry, onSelect, onCreated, selectedId, disabled = false,
  createLabel = 'Create folder and continue',
}: {
  folders: FolderDTO[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelect: (folder: FolderDTO) => void;
  onCreated: (folder: FolderDTO) => void;
  selectedId?: string | null;
  disabled?: boolean;
  createLabel?: string;
}) {
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [queued, setQueued] = useState(false);
  const [creatingNew, setCreatingNew] = useState(false);
  const createLock = useRef(false);
  const clientId = useRef<string | null>(null);

  async function create() {
    if (createLock.current || disabled || queued) return;
    if (!name.trim()) { setCreateError('Give the folder a name.'); return; }
    createLock.current = true;
    setCreating(true);
    setCreateError(null);
    clientId.current ??= newClientId();
    try {
      const result = await saveFolder({ clientId: clientId.current, name: name.trim() });
      if (result.outcome === 'saved') {
        const folder = result.folder as FolderDTO | undefined;
        if (!folder?._id || !folder.name) { setCreateError('Could not confirm that folder. Reload your folders before trying again.'); return; }
        onCreated(folder);
        onSelect(folder);
        setCreatingNew(false);
        setName('');
        clientId.current = null;
      } else if (result.outcome === 'queued') {
        setQueued(true);
      } else {
        setCreateError(result.reason ?? 'Could not create that folder. Try again.');
      }
    } catch {
      setCreateError('Could not create that folder. Your details are still here; try again.');
    } finally {
      createLock.current = false;
      setCreating(false);
    }
  }

  if (loading) return <div role="status" aria-label="Loading your folders" className="space-y-2"><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /></div>;
  if (error) return <div className="space-y-3"><Banner tone="error">{error}</Banner><Button className="min-h-11" onClick={onRetry} tone="secondary" disabled={disabled}>Retry folders</Button></div>;

  return (
    <div className="space-y-3">
      {folders.length > 0 && <>
        <div className="flex max-h-[42vh] flex-col gap-1.5 overflow-y-auto overscroll-contain">
          {folders.map(folder => (
            <button key={folder._id} type="button" disabled={disabled || creating} onClick={() => onSelect(folder)} aria-pressed={folder._id === selectedId} className={`flex min-h-14 shrink-0 items-center justify-between gap-3 r-touch border bg-[var(--paper)] px-4 py-3 text-left disabled:opacity-50 pressable ${folder._id === selectedId ? 'border-[var(--accent)]' : 'border-transparent'}`}>
              <span className="min-w-0">
                <span className="block break-words text-[13.5px] font-semibold text-[var(--ink)]">{folder.name}</span>
                <span className="block text-[12px] text-[var(--ink-2)]">{folder.contactCount ?? 0} {folder.contactCount === 1 ? 'person' : 'people'}</span>
              </span>
              <span aria-hidden="true" className="material-symbols-outlined shrink-0 text-[20px] text-[var(--accent)]">{folder._id === selectedId ? 'check_circle' : 'add_circle'}</span>
            </button>
          ))}
        </div>
        <Button className="min-h-11" tone="secondary" full disabled={disabled || creating || queued} aria-expanded={creatingNew} onClick={() => setCreatingNew(current => !current)}>
          {creatingNew ? 'Cancel new folder' : 'New folder'}
        </Button>
      </>}
      {(!folders.length || creatingNew) && <div className="space-y-3">
        <p className="text-[13px] leading-relaxed text-[var(--ink-2)]">{folders.length ? 'Name the new folder after the event where you met.' : 'Create your first folder. Name it after the event where you met.'}</p>
        {createError && <Banner tone="error">{createError}</Banner>}
        {queued ? (
          <Banner tone="info">Your folder is queued on this device. Keep these details here, reconnect, then reload your folders. <Link href="/folders" className="underline">Open folders</Link></Banner>
        ) : (
          <form onSubmit={event => { event.preventDefault(); void create(); }} className="space-y-3">
            <label className="block text-[13px] font-medium text-[var(--ink)]">
              Folder name
              <input value={name} onChange={event => setName(event.target.value)} disabled={disabled || creating} maxLength={120} autoComplete="off" autoFocus={folders.length > 0} className="mt-1.5 h-11 w-full r-touch border border-[var(--rule)] bg-[var(--paper)] px-3 text-[15px] outline-none focus:border-[var(--accent)]" />
            </label>
            <Button type="submit" className="min-h-11" tone="primary" full disabled={disabled || creating}>{creating ? 'Creating…' : createLabel}</Button>
          </form>
        )}
        <Button className="min-h-11" onClick={onRetry} tone="quiet" disabled={disabled || creating}>Reload folders</Button>
      </div>}
    </div>
  );
}
