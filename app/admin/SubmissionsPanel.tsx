'use client';

import { useEffect, useState } from 'react';
import { fullDateIST } from '@/lib/format';
import { EVENT_CATEGORIES } from '@/lib/event-types';
import { toISTInputValue, fromISTInputValue } from '@/lib/ist-datetime-input';
import { Banner, Button, Chip } from '../components/ui';
import { Panel, StatSkeletons } from './AdminUI';

/**
 * Events users have asked to put in the shared feed, and machine-extracted candidates awaiting the
 * same judgement.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A SEPARATE PANEL AND NOT PART OF THE EVENTS PANEL. That one lists through
 * `GET /api/events`, which now scopes to the caller — public, or no visibility key, or owned by the
 * viewer. A pending submission belongs to somebody else, so it matches none of those arms and is
 * invisible there. Offering users an "add for everyone" button with no review surface would be
 * offering a queue that silently goes nowhere.
 *
 * WHAT A REVIEWER IS ACTUALLY DECIDING. Approving publishes a stranger's `applyLink` to every
 * visitor, and `app/events/[id]/page.tsx` renders that value straight into an `href`. That is
 * precisely the phishing vector the admin guard on `POST /api/events` exists to close — which is why
 * the URL is shown here as monospace TEXT rather than as a link. A reviewer should read it; making
 * it clickable turns the review step into the attack it exists to prevent.
 *
 * REJECT DOES NOT DELETE, and the button says so. The user typed the event in, so it becomes their
 * private event again and they keep whatever they tracked or scanned against it. Rejecting is a
 * decision about the SHARED feed, not permission to destroy somebody's own record — hence "Keep
 * private" rather than "Reject".
 *
 * ── THE THIRD OPTION: CORRECT IT ────────────────────────────────────────────────────────────
 *
 * Approve and reject were the only two, and between them they had no answer for a submission that
 * was NEARLY right — approving published the flaw, rejecting threw the event away. That gap is what
 * keeps the microsite extraction half switched off: its one live extraction would enter the public
 * feed titled "Open Source India | India's #1 Open Source Event", because the model took the page's
 * `<title>`. So the reviewer can now fix the title, date, venue, area, organiser, link, description
 * and categories, and then approve.
 *
 * The editor is INLINE and REPLACES the read view, rather than a modal. Two reasons, and the first is
 * the real one: the judgement depends on reading the submitter's address and the raw registration
 * link WHILE correcting the title, and a modal covers exactly the context the decision needs. The
 * second is that the list response already carries every editable field, so unlike
 * `EditEventModal` there is nothing to fetch on open. Replacing the read view rather than expanding
 * below it keeps the queue scannable — a row never doubles in height.
 *
 * Its own file because `AdminDashboard.tsx` is already past 950 lines; a fifth panel inlined there
 * is the point where the file stops being readable.
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 */

export interface Submission {
  _id: string;
  title: string;
  description?: string;
  organizer?: string;
  venue?: string;
  area?: string;
  city?: string;
  format?: string;
  startDateTime: string;
  endDateTime?: string;
  category?: string[];
  tier?: string;
  isFree?: boolean;
  price?: number;
  applyLink?: string;
  sourceUrl?: string;
  isTechEvent?: boolean;
  /** Absent = in the shared feed. See the route: approve `$unset`s the key, it never stores 'public'. */
  visibility?: 'private' | 'pending' | 'public';
  createdAt: string;
  /**
   * Who produced the row. `'extracted'` means a model read it off a company page and nobody owns
   * it — which is why `submitter` is null for those, and why saying "an account with no user record"
   * about them was wrong and alarming.
   */
  origin?: 'user' | 'extracted';
  submitter?: { email: string; name: string } | null;
}

/** The eight fields `lib/events/submission-edit.ts` accepts, as form state. */
interface Draft {
  title: string;
  description: string;
  startDateTime: string;
  venue: string;
  area: string;
  organizer: string;
  applyLink: string;
  category: string[];
}

type FieldErrors = Record<string, string>;

function draftFrom(row: Submission): Draft {
  return {
    title: row.title ?? '',
    description: row.description ?? '',
    // IST wall clock, not `toISOString().slice(0,16)`. A datetime-local input holds text with no
    // zone, so the naive conversion shows UTC in a field the reviewer reads as IST and moves every
    // saved event 5.5 hours. See `lib/ist-datetime-input.ts`.
    startDateTime: toISTInputValue(row.startDateTime),
    venue: row.venue ?? '',
    area: row.area ?? '',
    organizer: row.organizer ?? '',
    applyLink: row.applyLink ?? '',
    category: Array.isArray(row.category) ? row.category : [],
  };
}

function statusOf(row: Submission): { label: string; className: string } {
  if (row.visibility === 'pending') {
    return { label: 'Waiting', className: 'bg-[var(--surface)] text-[var(--ink-2)]' };
  }
  if (row.visibility === 'private') {
    return { label: 'Kept private', className: 'bg-[var(--surface)] text-[var(--ink-2)]' };
  }
  return { label: 'In the feed', className: 'bg-[var(--paper)] text-[var(--accent)]' };
}

export default function SubmissionsPanel({ onChanged }: { onChanged: () => void }) {
  const [rows, setRows] = useState<Submission[]>([]);
  const [view, setView] = useState<'pending' | 'all'>('pending');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const [attempt, setAttempt] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const path = view === 'all' ? '/api/admin/submissions?includeDecided=true' : '/api/admin/submissions';
        const response = await fetch(path, { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (controller.signal.aborted) return;
        setRows(data.submissions ?? []);
        setLoadFailed(false);
      } catch {
        if (!controller.signal.aborted) setLoadFailed(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [view, attempt]);

  function reload() {
    setLoading(true);
    setAttempt(current => current + 1);
  }

  function openEditor(row: Submission) {
    setEditing(row._id);
    setDraft(draftFrom(row));
    setFieldErrors({});
    setError(null);
  }

  function closeEditor() {
    setEditing(null);
    setDraft(null);
    setFieldErrors({});
  }

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft(prev => (prev ? { ...prev, [key]: value } : prev));
    // Clear this field's error as soon as it is touched: a stale message beside a value the reviewer
    // has already corrected reads as the fix not having worked.
    setFieldErrors(prev => (key in prev ? { ...prev, [key]: '' } : prev));
  }

  function toggleCategory(name: string) {
    setDraft(prev =>
      prev
        ? {
            ...prev,
            category: prev.category.includes(name)
              ? prev.category.filter(c => c !== name)
              : [...prev.category, name],
          }
        : prev
    );
    setFieldErrors(prev => ({ ...prev, category: '' }));
  }

  async function saveEdit(id: string) {
    if (!draft) return;
    setBusy(id);
    setFieldErrors({});
    try {
      const res = await fetch('/api/admin/submissions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          // The whole editable set, not just the dirty fields, so clearing an input clears the
          // value. Empty strings become unsets in the validator; an empty required field comes back
          // as a field error rather than being silently ignored.
          edit: {
            title: draft.title,
            description: draft.description,
            startDateTime: fromISTInputValue(draft.startDateTime),
            venue: draft.venue,
            area: draft.area,
            organizer: draft.organizer,
            applyLink: draft.applyLink,
            category: draft.category,
          },
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => null);
        if (Array.isArray(data?.fields)) {
          const next: FieldErrors = {};
          for (const f of data.fields as Array<{ field: string; message: string }>) {
            next[f.field] = f.message;
          }
          setFieldErrors(next);
          setError(data.error || 'Some fields need fixing.');
        } else {
          setError(data?.error || `Could not save (HTTP ${res.status}).`);
        }
        return;
      }

      // Re-render from the SERVER's version of the row, not from the local draft. A silent
      // divergence between the two is how a reviewer approves what they think they typed rather
      // than what was stored.
      const data = await res.json();
      const saved = data.submission as Partial<Submission> | undefined;
      if (saved) {
        setRows(current =>
          current.map(r => (r._id === id ? { ...r, ...saved, _id: id } : r))
        );
      }
      closeEditor();
      const changed: string[] = Array.isArray(data.edited) ? data.edited : [];
      setNote(
        changed.length === 0
          ? 'Nothing had changed, so nothing was saved.'
          : `Saved ${changed.join(', ')}. Read it once more, then add it to the feed.`
      );
      setTimeout(() => setNote(null), 6000);
    } catch {
      setError('Could not save that correction.');
    } finally {
      setBusy(null);
    }
  }

  async function decide(id: string, decision: 'approve' | 'reject') {
    setBusy(id);
    try {
      const res = await fetch('/api/admin/submissions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, decision }),
      });
      if (res.status === 404 || res.status === 409) {
        setError('This submission is no longer waiting for review.');
        reload();
        onChanged();
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setRows(current => {
        const submitted = current.find(row => row._id === id);
        const removeFromView = view === 'pending' || (decision === 'reject' && submitted?.origin !== 'extracted');
        if (removeFromView) return current.filter(row => row._id !== id);
        return current.map(row => row._id === id
          ? { ...row, visibility: decision === 'approve' ? undefined : 'private' }
          : row);
      });
      onChanged();
      setNote(
        decision === 'approve'
          ? 'Approved — it is in the shared feed now.'
          : 'Kept out of the public feed. You can find the decision in the audit log.'
      );
      setTimeout(() => setNote(null), 4000);
    } catch {
      setError('Could not record that decision.');
      setTimeout(() => setError(null), 4000);
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <StatSkeletons count={2} />;

  if (loadFailed) {
    return <div role="alert">
      <p className="ty-body">Could not load submissions.</p>
      <button type="button" onClick={reload} className="min-h-11 font-semibold text-[var(--accent)]">Try again</button>
    </div>;
  }

  return (
    <div className="space-y-3">
      {error && <Banner tone="error">{error}</Banner>}
      {note && <Banner tone="ok">{note}</Banner>}
      <Panel
        title={view === 'pending' ? 'Waiting for review' : 'Submission history'}
        subtitle={view === 'pending'
          ? 'Check the details before publishing an event to the shared feed.'
          : 'Check the audit log for decisions to keep a submission private.'}
        action={<div className="flex gap-2">
            {(['pending', 'all'] as const).map(key => (
              <Chip
                key={key}
                onClick={() => {
                  if (key === view) return;
                  closeEditor();
                  setError(null);
                  setLoading(true);
                  setView(key);
                }}
                disabled={busy !== null}
                pressed={view === key}
              >
                {key === 'pending' ? 'Waiting' : 'All'}
              </Chip>
            ))}
          </div>}
      >

        {rows.length === 0 ? (
          <p className="mt-4 rounded-xl bg-[var(--paper)] px-4 py-6 text-center text-[13px] text-[var(--ink-2)]">
            {view === 'pending'
              ? 'Nothing waiting. Submissions appear here when somebody picks “Add for everyone”.'
              : 'No submissions yet.'}
          </p>
        ) : (
          <div className="mt-4 space-y-2">
            {rows.map(row => {
              const isEditing = editing === row._id;
              const pending = row.visibility === 'pending';
              const status = statusOf(row);

              return (
                <div
                  key={row._id}
                  className="rounded-xl bg-[var(--paper)] p-4 shadow-[inset_0_0_0_1px_var(--hairline)]"
                >
                  {isEditing && draft ? (
                    <div className="space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="t-label text-[var(--ink-2)]">Correcting this submission</p>
                        <span className="text-[11.5px] text-[var(--ink-2)]">
                          Nothing is published until you add it to the feed.
                        </span>
                      </div>

                      <Text
                        label="Title"
                        value={draft.title}
                        onChange={v => set('title', v)}
                        error={fieldErrors.title}
                      />

                      <div className="grid gap-3.5 sm:grid-cols-2">
                        <Text
                          type="datetime-local"
                          label="Starts (IST)"
                          value={draft.startDateTime}
                          onChange={v => set('startDateTime', v)}
                          error={fieldErrors.startDateTime}
                        />
                        <Text
                          label="Organiser"
                          value={draft.organizer}
                          onChange={v => set('organizer', v)}
                          error={fieldErrors.organizer}
                        />
                      </div>

                      <div className="grid gap-3.5 sm:grid-cols-2">
                        <Text
                          label="Venue"
                          value={draft.venue}
                          onChange={v => set('venue', v)}
                          error={fieldErrors.venue}
                        />
                        <Text
                          label="Area"
                          value={draft.area}
                          onChange={v => set('area', v)}
                          error={fieldErrors.area}
                        />
                      </div>

                      <Text
                        label="Registration link"
                        value={draft.applyLink}
                        onChange={v => set('applyLink', v)}
                        error={fieldErrors.applyLink}
                      />

                      <label className="block">
                        <span className="t-label mb-1.5 block text-[var(--ink-2)]">Description</span>
                        <textarea
                          value={draft.description}
                          onChange={e => set('description', e.target.value)}
                          rows={4}
                          className={`w-full rounded-[var(--r-touch)] border bg-[var(--surface)] px-3 py-2 text-base leading-relaxed text-[var(--ink)] ${
                            fieldErrors.description
                              ? 'border-[var(--live)]'
                              : 'border-[var(--rule)] focus:border-[var(--accent)]'
                          }`}
                        />
                        {fieldErrors.description && (
                          <span className="mt-1 block text-[12px] text-[var(--live)]">
                            {fieldErrors.description}
                          </span>
                        )}
                      </label>

                      <div>
                        <p className="t-label mb-2 text-[var(--ink-2)]">Categories</p>
                        <div className="flex flex-wrap gap-1.5">
                          {EVENT_CATEGORIES.map(name => {
                            const on = draft.category.includes(name);
                            return (
                              <Chip
                                key={name}
                                onClick={() => toggleCategory(name)}
                                pressed={on}
                              >
                                {name}
                              </Chip>
                            );
                          })}
                        </div>
                        {fieldErrors.category && (
                          <p className="mt-1.5 text-[12px] text-[var(--live)]">{fieldErrors.category}</p>
                        )}
                        <p className="mt-2 text-[11.5px] text-[var(--ink-2)]">
                          {/* Stated, because it is derived and the reviewer cannot set it here. */}
                          Whether this counts as a tech event follows from these categories.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button size="sm" disabled={!!busy} onClick={() => void saveEdit(row._id)}>
                          {busy === row._id ? 'Saving…' : 'Save corrections'}
                        </Button>
                        <Button size="sm" tone="quiet" disabled={!!busy} onClick={closeEditor}>Cancel</Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                      <div className="min-w-0 flex-1">
                        <p className="text-base font-semibold text-[var(--ink)]">{row.title}</p>
                        <p className="mt-0.5 text-[12.5px] text-[var(--ink-2)]">
                          {fullDateIST(row.startDateTime)}
                          {row.venue ? ` · ${row.venue}` : ''}
                          {row.area ? `, ${row.area}` : ''}
                          {row.format ? ` · ${row.format}` : ''}
                        </p>
                        <p className="mt-0.5 text-[12px] text-[var(--ink-2)]">
                          {/* Who — or what — is asking is part of the judgement being made. */}
                          {row.origin === 'extracted'
                            ? 'Company page'
                            : row.submitter?.email ?? 'Unknown submitter'}
                          {row.organizer ? ` · ${row.organizer}` : ''}
                          {row.isTechEvent ? ' · Tech' : ' · Non-tech'}
                          {row.tier === 'flagship' && ' · Flagship'}
                          {row.tier === 'community' && ' · Community'}
                        </p>

                        {row.description && (
                          <p className="mt-2 line-clamp-3 text-[12.5px] leading-relaxed text-[var(--ink-2)]">
                            {row.description}
                          </p>
                        )}

                        {(row.applyLink || row.sourceUrl) && (
                          <p className="mt-2 break-all font-mono text-[11.5px] text-[var(--ink-2)]">
                            {/* Deliberately NOT a link — see the header. */}
                            {row.applyLink || row.sourceUrl}
                          </p>
                        )}

                        {row.category && row.category.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {row.category.map(c => (
                              <span
                                key={c}
                                className="rounded-full bg-[var(--surface)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--ink-2)] shadow-[inset_0_0_0_1px_var(--hairline)]"
                              >
                                {c}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-wrap gap-2 sm:flex-col">
                        {view === 'all' && (
                          <span
                            className={`rounded-full px-2.5 py-1 text-center text-[10.5px] font-bold shadow-[inset_0_0_0_1px_var(--hairline)] ${status.className}`}
                          >
                            {status.label}
                          </span>
                        )}
                        {pending && (
                          <>
                            <Button size="sm" disabled={!!busy} onClick={() => void decide(row._id, 'approve')}>
                              Add to feed
                            </Button>
                            <Button size="sm" tone="secondary" disabled={!!busy} onClick={() => openEditor(row)}>
                              Edit
                            </Button>
                            <Button size="sm" tone="quiet" disabled={!!busy} onClick={() => void decide(row._id, 'reject')}>
                              Keep private
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Panel>
    </div>
  );
}

/* ────────────────────────────── field primitive ────────────────────────────── */

function Text({
  label,
  value,
  onChange,
  error,
  type = 'text',
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  type?: string;
}) {
  return (
    <label className="block">
      <span className="t-label mb-1.5 block text-[var(--ink-2)]">{label}</span>
      <input
        type={type}
        value={value}
        onChange={e => onChange(e.target.value)}
        className={`h-11 w-full min-w-0 rounded-[var(--r-touch)] border bg-[var(--surface)] px-3 text-base text-[var(--ink)] ${
          error ? 'border-[var(--live)]' : 'border-[var(--rule)] focus:border-[var(--accent)]'
        }`}
      />
      {error && <span className="mt-1 block text-[12px] text-[var(--live)]">{error}</span>}
    </label>
  );
}
