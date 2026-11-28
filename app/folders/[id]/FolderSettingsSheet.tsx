'use client';

import { useState } from 'react';
import Sheet from '../../components/Sheet';
import { Banner, Button } from '../../components/ui';
import type { FolderDTO } from '@/lib/contacts/types';
import { dayKeyIST } from '@/lib/format';

export function folderSettingsPatch(folder: FolderDTO, draft: { name: string; venue: string; note: string; eventDate: string }) {
  if (folder.implicit) return { note: draft.note.trim() };
  return {
    name: draft.name.trim(), venue: draft.venue.trim(), note: draft.note.trim(),
    ...(draft.eventDate ? { eventDate: `${draft.eventDate}T12:00:00+05:30` } : {}),
  };
}

/**
 * Rename, re-date, archive or delete a folder.
 *
 * `PATCH /api/folders/[id]` has handled name/note/venue/eventDate/archived since the folder model
 * existed, and `DELETE` cascades the folder's contacts — and NOTHING in the app called either. The
 * only PATCH calls anywhere in `app/` went to `/api/contacts/`. So a folder created with a typo, or
 * one auto-created from a tracker confirmation with an unwieldy event title, was permanent.
 *
 * THREE THINGS THIS IS CAREFUL ABOUT:
 *
 * · DELETE TAKES THE PEOPLE WITH IT, and says the number out loud before you confirm. Contacts are
 *   meaningless without their folder — a contact records "who I met at this event" — so the cascade
 *   is right, but it is also the one irreversible action in the scan feature. A generic "Are you
 *   sure?" would not tell you that 12 people are about to go.
 *
 * · ARCHIVE IS OFFERED FIRST, and is what the copy steers toward. `listFolders` excludes archived
 *   folders by default, so it does everything "get this off my list" needs without destroying
 *   anything, and it is reversible from the folders list.
 *
 * · A NAME CLASH IS A 409 AND IS REPORTED AS ONE. `{ userId, slug }` is unique, so renaming onto an
 *   existing folder's name fails — and the route's duplicate-key handler branches on `keyPattern`
 *   precisely so this reports the name and not some unrelated index. Do not turn this into a generic
 *   error: "you already have a folder called that" is actionable, "could not save" is not.
 */
export default function FolderSettingsSheet({
  folder,
  contactCount,
  onClose,
  onSaved,
  onDeleted,
}: {
  folder: FolderDTO;
  contactCount: number;
  onClose: () => void;
  onSaved: () => void;
  onDeleted: () => void;
}) {
  const [name, setName] = useState(folder.name);
  const [venue, setVenue] = useState(folder.venue ?? '');
  const [note, setNote] = useState(folder.note ?? '');
  const [eventDate, setEventDate] = useState(
    // IST: a folder auto-created from an event copies its start instant, and an event before
    // 05:30 IST is the PREVIOUS day in UTC, so `toISOString()` showed (and re-saved) the wrong date.
    folder.eventDate ? dayKeyIST(folder.eventDate) : ''
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const archived = Boolean(folder.archivedAt);

  async function patch(body: Record<string, unknown>, then: () => void) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/folders/${folder._id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.status === 409) {
        // Named, not generic — see the header.
        setError('You already have a folder with that name.');
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      then();
    } catch {
      setError('Could not save that. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!folder.implicit && !name.trim()) {
      setError('Give the folder a name.');
      return;
    }
    await patch(
      folderSettingsPatch(folder, { name, venue, note, eventDate }),
      onSaved
    );
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/folders/${folder._id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      onDeleted();
    } catch {
      setError('Could not delete that folder.');
      setBusy(false);
    }
  }

  const field =
    'mt-1.5 h-11 w-full r-touch bg-[var(--paper)] px-3.5 text-[15px] text-[var(--ink)] shadow-[inset_0_0_0_1px_var(--rule)] outline-none focus:shadow-[inset_0_0_0_2px_var(--accent)]';

  return (
    <Sheet
      open
      onClose={onClose}
      title="Folder settings"
      subtitle={folder.name}
      labelledBy="folder-settings-title"
      footer={
        <Button className="min-h-11" tone="primary" full onClick={() => void save()} disabled={busy}>
          {busy ? 'Saving…' : 'Save changes'}
        </Button>
      }
    >
      {error && (
        <div className="mb-4">
          <Banner tone="error">{error}</Banner>
        </div>
      )}

      {folder.implicit ? <p className="text-[13.5px] leading-relaxed text-[var(--ink-2)]">For people you met outside an event. You can add a private note below.</p> : <>
      <label className="block">
        <span className="t-label text-[var(--ink-2)]">Name</span>
        <input value={name} onChange={e => setName(e.target.value)} className={field} />
      </label>

      <label className="mt-4 block">
        <span className="t-label text-[var(--ink-2)]">Date</span>
        <input
          type="date"
          value={eventDate}
          onChange={e => setEventDate(e.target.value)}
          className={field}
        />
      </label>

      <label className="mt-4 block">
        <span className="t-label text-[var(--ink-2)]">Venue</span>
        <input value={venue} onChange={e => setVenue(e.target.value)} className={field} />
      </label>
      </>}

      <label className="mt-4 block">
        <span className="t-label text-[var(--ink-2)]">Note</span>
        <textarea
          value={note}
          onChange={e => setNote(e.target.value)}
          rows={2}
          className="mt-1.5 w-full resize-none r-touch bg-[var(--paper)] px-3.5 py-2.5 text-[15px] leading-relaxed text-[var(--ink)] shadow-[inset_0_0_0_1px_var(--rule)] outline-none focus:shadow-[inset_0_0_0_2px_var(--accent)]"
        />
      </label>

      {/* Archive before delete, deliberately: it does what "clear this off my list" means and
          destroys nothing. */}
      {!folder.implicit && <>
      <div className="rule-t mt-6 pt-4">
        <p className="t-label text-[var(--ink-2)]">
          {archived ? 'Archived' : 'Tidy up'}
        </p>
        <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--ink-2)]">
          {archived
            ? 'This folder is hidden from your folder list. Its people are untouched.'
            : 'Archiving hides it from your folder list and keeps everybody in it. Reversible.'}
        </p>
        <Button
          tone="quiet"
          icon={archived ? 'unarchive' : 'archive'}
          onClick={() => void patch({ archived: !archived }, onSaved)}
          disabled={busy}
        >
          {archived ? 'Un-archive' : 'Archive this folder'}
        </Button>
      </div>

      <div className="rule-t mt-6 pt-4">
        <p className="t-label text-[var(--live)]">Delete</p>
        <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--ink-2)]">
          {/* The number, before the confirm — not after. */}
          {contactCount > 0 ? (
            <>
              This also deletes the{' '}
              <strong className="text-[var(--ink)]">
                {contactCount} {contactCount === 1 ? 'person' : 'people'}
              </strong>{' '}
              in it, including their notes and follow-ups. It cannot be undone. Export the CSV first
              if you want to keep them.
            </>
          ) : (
            'This folder has nobody in it. Deleting it cannot be undone.'
          )}
        </p>
        {confirmDelete ? (
          <div className="mt-2 flex flex-wrap gap-2">
            <Button tone="danger" onClick={() => void remove()} disabled={busy}>
              {busy
                ? 'Deleting…'
                : contactCount > 0
                  ? `Delete folder and ${contactCount} ${contactCount === 1 ? 'person' : 'people'}`
                  : 'Delete this folder'}
            </Button>
            <Button tone="quiet" onClick={() => setConfirmDelete(false)} disabled={busy}>
              Keep it
            </Button>
          </div>
        ) : (
          <Button tone="quiet" icon="delete" onClick={() => setConfirmDelete(true)} disabled={busy}>
            Delete this folder
          </Button>
        )}
      </div>
      </>}
    </Sheet>
  );
}
