'use client';

import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Banner, Button, Chip, Well } from '../components/ui';
import { NoRows, Panel, StatCard, num } from './AdminUI';
import ImpactDialog from './ImpactDialog';
import { relativeTime } from '@/lib/format';
import { SOURCE_TYPES } from '@/lib/sources/admin-validate';
import { calendarFromUrl, communitySources } from './source-entry';
import styles from './admin-dashboard.module.css';

/**
 * Sources — 423 rows that were invisible unless you queried the database.
 *
 * ── WHAT THIS PANEL ADDS OVER THE LIST IT REPLACES ──────────────────────────────────────────
 *
 * The old version showed one flat list and four aggregate numbers. The aggregate is the problem: the
 * health is wildly uneven BY KIND, and averaging hides the only thing worth acting on. Measured on
 * this corpus — 86 Luma calendars of which 65 produce nothing, 261 Meetup groups of which 97 produce
 * nothing, and 138 rows with five or more consecutive empty scrapes being re-fetched every night.
 *
 * Those two are not the same finding. A Meetup group with nothing scheduled this fortnight is
 * healthy; a Luma calendar that has never returned an event probably never will. So the kind table
 * comes first, and the row list is filterable to one kind.
 *
 * ── WHY BULK DISABLE SENDS IDS AND NOT A RULE ───────────────────────────────────────────────
 *
 * The tempting design is one button that means "disable everything dead". This repo has already paid
 * for a rule that silently selected rows nobody looked at: a per-run cap of 120 against 200 known
 * Meetup groups dropped the same 80 every night, and the tail contained
 * `microsoft-reactor-bengaluru` (6 events) and the Linux Foundation's group (7) — exactly the
 * coverage that was being written off as a supply gap. So the operator selects, reads the names, and
 * the ids go up explicitly. One audit row covers the batch, so one Undo re-enables all of it.
 *
 * Disabling is never destructive: the row and its discovery state survive, and the pipeline simply
 * stops fetching it. Deleting IS destructive and is steered against — a source currently producing
 * events refuses to delete without an override.
 */

export interface SourceRow {
  id: string;
  kind: string | null;
  handle: string | null;
  name: string;
  url: string | null;
  enabled: boolean;
  lastScrapedAt: string | null;
  lastEventCount: number;
  consecutiveEmptyScrapes: number;
}

export interface KindBucket {
  kind: string;
  total: number;
  producing: number;
  quiet: number;
  never: number;
  dead: number;
  backoffCandidates: number;
  disabled: number;
  events: number;
}

export interface SourcesData {
  total: number;
  producing: number;
  quiet: number;
  never: number;
  dead: number;
  backoffCandidates: number;
  byKind: KindBucket[];
  lastScrapedAt: string | null;
  rows: SourceRow[];
}

/** Register a community directly or keep an inventory entry for a dedicated adapter. */
function NewSourceForm({ onCreated }: { onCreated: (name: string) => void }) {
  const [form, setForm] = useState({ name: '', type: 'ical', url: '', kind: '', handle: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const calendar = calendarFromUrl(form.url);
  const publicUrl = form.url.trim().split(/[?#]/)[0].replace(/\/$/, '');
  const chapter = chapters.get(calendar?.url ?? publicUrl) ?? chapters.get(publicUrl + '/');

  async function submit() {
    if (chapter) return;
    setSaving(true);
    setError(null);
    setFieldErrors({});
    try {
      const res = await fetch('/api/sources', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, ...calendar }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        if (Array.isArray(data?.fields)) {
          const next: Record<string, string> = {};
          for (const f of data.fields as Array<{ field: string; message: string }>) next[f.field] = f.message;
          setFieldErrors(next);
        }
        setError(data?.error || `Could not create (HTTP ${res.status}).`);
        return;
      }
      onCreated(form.name.trim() || 'source');
      setForm({ name: '', type: 'ical', url: '', kind: '', handle: '' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create source.');
    } finally {
      setSaving(false);
    }
  }

  const input = (key: keyof typeof form, label: string, placeholder: string) => (
    <label className="block">
      <span className="ty-meta block mb-1">{label}</span>
      <input
        type={key === 'url' ? 'url' : 'text'}
        required={key === 'name' || key === 'url'}
        aria-invalid={!!fieldErrors[key]}
        value={form[key]}
        onChange={e => setForm(prev => ({ ...prev, [key]: e.target.value }))}
        placeholder={placeholder}
        className={`h-11 w-full rounded-[var(--r-touch)] bg-[var(--surface)] px-3 text-base text-[var(--ink)] focus:outline-none ${
          fieldErrors[key]
            ? 'shadow-[inset_0_0_0_1px_var(--live)]'
            : 'shadow-[inset_0_0_0_1px_var(--hairline-strong)] focus:shadow-[inset_0_0_0_2px_var(--accent)]'
        }`}
      />
      {fieldErrors[key] && <span className="mt-1 block text-[12px] text-[var(--live)]">{fieldErrors[key]}</span>}
    </label>
  );

  return (
    <form className="mb-3 rounded-xl bg-[var(--paper)] p-4 shadow-[inset_0_0_0_1px_var(--hairline)]"
      onSubmit={event => { event.preventDefault(); if (!saving) void submit(); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        {input('name', 'Source name', 'Community or organiser')}
        {input('url', 'Public calendar URL', 'https://…')}
      </div>
      {chapter ? <p role="status" className="mt-3 text-sm text-[var(--accent)]">
        {chapter.label} is already included. See Communities for its status.
      </p> : calendar ? <p className="mt-3 text-sm text-[var(--accent)]">
        {calendar.kind === 'meetup-group' ? 'Meetup group' : 'Luma calendar'} · {calendar.handle} · Included in scheduled discovery
      </p> : <div className="mt-3">
        <p className="text-[13px] leading-relaxed text-[var(--ink-2)]">
          Paste a Meetup group or Luma calendar URL (luma.com/calendar/cal-…) for automatic checks.
          Other sites need a matching scraper. Registering their URL adds it to the inventory.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="ty-meta block mb-1">Type</span>
            <select
              value={form.type}
              onChange={e => setForm(prev => ({ ...prev, type: e.target.value }))}
              className="h-11 w-full rounded-[var(--r-touch)] bg-[var(--surface)] px-3 text-base text-[var(--ink)] shadow-[inset_0_0_0_1px_var(--hairline-strong)] focus:outline-none focus:shadow-[inset_0_0_0_2px_var(--accent)]"
            >
              {SOURCE_TYPES.map(t => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          {input('kind', 'Kind (optional)', 'Adapter name')}
          {input('handle', 'Handle (optional)', 'Calendar ID')}
        </div>
        <p className="ty-meta mt-2">Enter both kind and handle or leave both blank.</p>
      </div>}
      {error && (
        <p role="alert" className="mt-2 rounded-xl border-l-2 border-l-[var(--live)] bg-[var(--paper)] px-3 py-2 text-[12.5px] text-[var(--live)]">
          {error}
        </p>
      )}
      <div className="mt-3">
        <Button type="submit" disabled={saving || !!chapter}>
          {saving ? 'Registering…' : 'Register source'}
        </Button>
      </div>
    </form>
  );
}

const HEALTH_FILTERS = [
  ['all', 'All'], ['communities', 'Communities'], ['needsReview', 'Needs review'], ['producing', 'Producing'],
  ['quiet', 'Quiet'], ['never', 'Never scraped'], ['dead', 'Six empty runs'], ['disabled', 'Off'],
] as const;

type Health = (typeof HEALTH_FILTERS)[number][0];
const chapters = new Map(communitySources.map(calendar => [calendar.url, calendar]));

export function needsSourceReview(row: SourceRow) {
  return row.enabled && row.consecutiveEmptyScrapes >= 6;
}

function SourceIndicator({ row }: { row: SourceRow }) {
  // Hollow rings distinguish provisional readings from sustained empty runs.
  const state = !row.enabled ? 'Disabled' :
    !row.lastScrapedAt ? 'Never checked' :
    row.lastEventCount > 0 ? 'Producing' :
    needsSourceReview(row) ? 'Six or more empty runs' : 'Last run empty';
  return <span role="img" aria-label={state} title={state} className={styles.sourceIndicator}
    data-status={state} />;
}

export default function SourcesPanel({
  sources,
  onChanged,
}: {
  sources: SourcesData;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string; auditId?: string | null } | null>(null);
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState('');
  const [kind, setKind] = useState<string>('all');
  const search = useSearchParams();
  const health = HEALTH_FILTERS.find(([id]) => id === search.get('health'))?.[0] ?? 'all';
  function setHealth(next: Health) {
    if (next === health) return;
    const params = new URLSearchParams(window.location.search);
    if (next === 'all') params.delete('health');
    else params.set('health', next);
    window.history.pushState(null, '', '/admin?' + params);
    setSelected(new Set());
    if (next === 'communities') setKind('all');
  }
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmingDelete, setConfirmingDelete] = useState<SourceRow | null>(null);

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return sources.rows.filter(r => {
      if (kind !== 'all' && (r.kind ?? 'built-in') !== kind) return false;
      if (health === 'communities' && !chapters.has(r.url ?? '')) return false;
      if (health === 'needsReview' && !needsSourceReview(r)) return false;
      if (health === 'producing' && r.lastEventCount <= 0) return false;
      if (health === 'quiet' && !(r.lastScrapedAt && r.lastEventCount === 0)) return false;
      if (health === 'never' && r.lastScrapedAt) return false;
      if (health === 'dead' && r.consecutiveEmptyScrapes < 6) return false;
      if (health === 'disabled' && r.enabled) return false;
      if (!q) return true;
      return `${r.name} ${r.handle ?? ''} ${r.kind ?? ''} ${r.url ?? ''}`.toLowerCase().includes(q);
    });
  }, [sources.rows, filter, kind, health]);

  const pendingChecks = useMemo(() => {
    if (health !== 'communities') return [];
    const known = new Set(sources.rows.map(row => row.url));
    const q = filter.trim().toLowerCase();
    return communitySources.filter(calendar =>
      !known.has(calendar.url) && (calendar.label + ' ' + calendar.url).toLowerCase().includes(q));
  }, [health, sources.rows, filter]);

  // A restored URL or a narrower search can hide an earlier selection.
  // The bulk count and payload both describe the rows currently visible.
  const visibleSelection = rows.filter(row => selected.has(row.id));

  const toggleSelected = (id: string) =>
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function setEnabled(row: SourceRow, enabled: boolean) {
    setBusy(row.id);
    setNote(null);
    try {
      const res = await fetch(`/api/admin/sources/${row.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((json as { error?: string }).error ?? `HTTP ${res.status}`);
      setNote({
        ok: true,
        text: `${row.name} ${enabled ? 'enabled' : 'disabled'}.`,
        auditId: (json as { auditId?: string }).auditId,
      });
      onChanged();
    } catch (err) {
      setNote({ ok: false, text: `Could not update ${row.name} (${err instanceof Error ? err.message : 'failed'}).` });
    } finally {
      setBusy(null);
    }
  }

  async function bulk(enabled: boolean) {
    const ids = visibleSelection.map(row => row.id);
    if (ids.length === 0) return;
    setBusy('bulk');
    setNote(null);
    try {
      const res = await fetch('/api/admin/sources/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, enabled }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        changed?: number;
        skipped?: number;
        auditId?: string | null;
        detail?: string;
      };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setNote({
        ok: true,
        text:
          json.detail ??
          `${json.changed} source${json.changed === 1 ? '' : 's'} ${enabled ? 'enabled' : 'disabled'}` +
            (json.skipped ? ` (${json.skipped} already were)` : '') +
            '.',
        auditId: json.auditId,
      });
      setSelected(new Set());
      onChanged();
    } catch (err) {
      setNote({ ok: false, text: `Bulk change failed (${err instanceof Error ? err.message : 'failed'}).` });
    } finally {
      setBusy(null);
    }
  }

  async function destroy(row: SourceRow, force: boolean) {
    setConfirmingDelete(null);
    setBusy(row.id);
    setNote(null);
    try {
      const res = await fetch(`/api/admin/sources/${row.id}${force ? '?force=true' : ''}`, {
        method: 'DELETE',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((json as { error?: string }).error ?? `HTTP ${res.status}`);
      setNote({
        ok: true,
        text: `${row.name} deleted. Restorable from the audit log.`,
        auditId: (json as { auditId?: string }).auditId,
      });
      onChanged();
    } catch (err) {
      setNote({ ok: false, text: `Could not delete ${row.name} (${err instanceof Error ? err.message : 'failed'}).` });
    } finally {
      setBusy(null);
    }
  }

  async function undo(auditId: string) {
    setBusy(auditId);
    try {
      const res = await fetch('/api/admin/audit/undo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: auditId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((json as { error?: string }).error ?? `HTTP ${res.status}`);
      setNote({ ok: true, text: 'Undone.' });
      onChanged();
    } catch (err) {
      setNote({ ok: false, text: `Could not undo (${err instanceof Error ? err.message : 'failed'}).` });
    } finally {
      setBusy(null);
    }
  }

  /** Select everything currently visible — so a bulk action can only ever hit what is on screen. */
  const selectVisible = () => setSelected(new Set(rows.map(r => r.id)));
  // Bound explicit selections to the server's /api/admin/sources/bulk limit.
  const bulkLimit = 300;

  return (
    <div className="space-y-5">
      {health === 'all' && <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Sources tracked" value={num(sources.total)} sub={`${sources.producing} producing`} />
        <StatCard
          label="No recent results"
          value={num(sources.quiet + sources.never)}
          sub={`${sources.never} never scraped`}
          tone={sources.quiet + sources.never > 0 ? 'warn' : undefined}
        />
        <StatCard
          label="Six or more empty runs"
          value={num(sources.dead)}
          sub="includes disabled sources"
          tone={sources.dead > 0 ? 'warn' : undefined}
        />
        <StatCard
          label="Last scrape"
          value={sources.lastScrapedAt ? relativeTime(sources.lastScrapedAt) : 'never'}
          sub={`${sources.backoffCandidates} could be backed off`}
        />
      </div>

      <Panel
        title="Source health"
        subtitle="Choose a source type to filter the list below."
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-[12.5px]">
            <thead>
              <tr className="border-b border-[color:var(--hairline)] text-left">
                {['Kind', 'Total', 'Producing', 'Quiet', 'Never', '6+ empty', 'Off', 'Events'].map(h => (
                  <th key={h} className="t-label whitespace-nowrap py-2 pr-3 text-[var(--ink-2)]">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sources.byKind.map(k => (
                <tr key={k.kind} className="border-b border-[var(--rule)] last:border-0">
                  <td className="py-2.5 pr-3">
                    <button
                      type="button"
                      onClick={() => { setKind(kind === k.kind ? 'all' : k.kind); setSelected(new Set()); }}
                      aria-pressed={kind === k.kind}
                      className={`min-h-11 font-mono text-[12px] font-semibold hover:underline ${
                        kind === k.kind ? 'text-[var(--accent)]' : 'text-[var(--ink)]'
                      }`}
                    >
                      {k.kind}
                    </button>
                  </td>
                  <td className="tnum py-2.5 pr-3 font-semibold">{k.total}</td>
                  <td className="tnum py-2.5 pr-3 text-[var(--accent)]">{k.producing}</td>
                  <td className="tnum py-2.5 pr-3 text-[var(--ink-2)]">{k.quiet}</td>
                  <td className="tnum py-2.5 pr-3 text-[var(--ink-2)]">{k.never}</td>
                  <td className={`tnum py-2.5 pr-3 ${k.dead > 0 ? 'font-semibold text-[var(--live)]' : 'text-[var(--ink-2)]'}`}>
                    {k.dead}
                  </td>
                  <td className="tnum py-2.5 pr-3 text-[var(--ink-2)]">{k.disabled}</td>
                  <td className="tnum py-2.5 pr-3">{k.events}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[12px] leading-relaxed text-[var(--ink-2)]">
          Needs review shows enabled sources with six or more consecutive empty scrapes. You can disable or re-enable a source here.
        </p>
      </Panel>

      </>}

      <Panel
        title={health === 'communities' ? 'Community calendars' :
          health === 'needsReview' ? 'Quiet sources (' + rows.length + ')' : `Sources (${rows.length} of ${sources.total})`}
        subtitle={kind !== 'all' ? <button className="min-h-11 text-[var(--accent)]"
          onClick={() => { setKind('all'); setSelected(new Set()); }}>Clear {kind} filter</button>
          : health === 'communities' && 'Official calendars and local groups in the community workflow.'}
        action={
          <Button size="sm" tone={adding ? 'quiet' : 'secondary'} aria-expanded={adding} onClick={() => setAdding(v => !v)}>
            {adding ? 'Cancel' : 'Add source'}
          </Button>
        }
      >
        <div className="flex flex-wrap items-center gap-2 pb-3">
          <label className="relative basis-full">
            <span className="sr-only">Filter sources</span>
            <span
              aria-hidden="true"
              className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-[var(--ink-3)]"
            >
              search
            </span>
            <input
              value={filter}
              onChange={e => setFilter(e.target.value)}
              type="search" placeholder="Search sources"
              className="h-11 w-full r-touch border border-[var(--control-border)] bg-[var(--surface)] pl-10 pr-4 text-base text-[var(--ink)]"
            />
          </label>
          {HEALTH_FILTERS.map(([id, label]) => (
            <Chip key={id} pressed={health === id} onClick={() => setHealth(id)}>
              {label}
            </Chip>
          ))}
        </div>

        {adding && (
          <NewSourceForm
            onCreated={created => {
              setAdding(false);
              setNote({ ok: true, text: `Registered “${created}”.` });
              onChanged();
            }}
          />
        )}

        {note && (
          <Banner tone={note.ok ? 'ok' : 'error'}>
            <span className="flex flex-wrap items-center gap-2">
              {note.text}
              {note.ok && note.auditId && (
                <Button size="sm" tone="quiet" disabled={!!busy} onClick={() => undo(note.auditId!)}>
                  Undo
                </Button>
              )}
            </span>
          </Banner>
        )}

        {/*
          The bulk bar only appears with a selection, and it always states the COUNT it will act on.
          "Disable 138 sources" is a sentence somebody can refuse; a rule that quietly picks them is
          not.
        */}
        {visibleSelection.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-[var(--accent-soft)] px-3 py-2">
            <span className="text-[13px] font-semibold text-[var(--ink)]" role="status">{visibleSelection.length} selected
              {visibleSelection.length > bulkLimit && ` · Select at most ${bulkLimit} sources`}
            </span>
            <span className="flex-1" />
            <Button size="sm" tone="quiet" disabled={!!busy || visibleSelection.length > bulkLimit} onClick={() => bulk(false)}>
              Disable {visibleSelection.length}
            </Button>
            <Button size="sm" tone="quiet" disabled={!!busy || visibleSelection.length > bulkLimit} onClick={() => bulk(true)}>
              Enable {visibleSelection.length}
            </Button>
            <Button size="sm" tone="quiet" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
          </div>
        )}

        {pendingChecks.length > 0 && <details open={rows.length === 0} className="my-3 rounded-xl bg-[var(--paper)] px-4">
          <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Waiting for the first check ({pendingChecks.length})</summary>
          <p className="ty-meta mt-1">Health and collection controls appear after the first run.</p>
          <ul className="mt-2 grid sm:grid-cols-2 sm:gap-x-4">
            {pendingChecks.map(calendar => <li key={calendar.url}>
              <a className={styles.manage} target="_blank" rel="noopener noreferrer" href={calendar.url}>
                {calendar.label}
              </a>
            </li>)}
          </ul>
        </details>}

        {rows.length === 0 && pendingChecks.length === 0 ? (
          <NoRows>No sources match.</NoRows>
        ) : rows.length > 0 && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 py-2 text-[12px] text-[var(--ink-2)]">
              {rows.length <= bulkLimit ? <button type="button" onClick={selectVisible} className="min-h-11 font-semibold text-[var(--accent)] hover:underline">
                Select all {rows.length} shown
              </button> : <span>Filter to {bulkLimit} or fewer to select all</span>}
              <span>events on the last run</span>
            </div>
            <div className="max-h-[560px] overflow-y-auto">
              <ul className="divide-y divide-[var(--rule)]">
                {rows.map(row => {
                  const dead = row.consecutiveEmptyScrapes >= 6;
                  const chapter = chapters.get(row.url ?? '');
                  return (
                    <li key={row.id} className={styles.sourceRow}>
                      <label>
                        <input
                          type="checkbox"
                          disabled={!!busy}
                          checked={selected.has(row.id)}
                          onChange={() => toggleSelected(row.id)}
                          aria-label={`Select ${row.name}`}
                          className="h-5 w-5 accent-[var(--accent)]"
                        />
                      </label>
                      <SourceIndicator row={row} />
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-semibold text-[var(--ink)]">
                          {chapter ? <a href={chapter.url} target="_blank" rel="noopener noreferrer"
                            className="text-[var(--accent)] hover:underline">{row.name}</a> : row.name}
                          {!row.enabled && (
                            <span className="ml-2 rounded bg-[var(--paper)] px-1.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wide text-[var(--ink-2)]">
                              off
                            </span>
                          )}
                        </p>
                        <p className="text-[12px] text-[var(--ink-2)]">
                          {row.kind ?? 'built-in'} ·{' '}
                          {row.lastScrapedAt ? `scraped ${relativeTime(row.lastScrapedAt)}` : 'never scraped'}
                          {dead && (
                            <span className="font-semibold text-[var(--live)]">
                              {' '}
                              · {row.consecutiveEmptyScrapes} empty runs
                            </span>
                          )}
                        </p>
                      </div>
                      <span className="tnum shrink-0 text-[12.5px] font-semibold text-[var(--ink)]">
                        {row.lastScrapedAt ? num(row.lastEventCount) : '—'}
                      </span>
                      <div className={styles.sourceActions}>
                        <Button
                          size="sm"
                          tone="quiet"
                          aria-label={(row.enabled ? 'Disable ' : 'Enable ') + row.name}
                          disabled={!!busy}
                          onClick={() => setEnabled(row, !row.enabled)}
                        >
                          {row.enabled ? 'Disable' : 'Enable'}
                        </Button>
                        <Button
                          size="sm"
                          tone="danger"
                          aria-label={'Delete ' + row.name}
                          disabled={!!busy}
                          onClick={() => setConfirmingDelete(row)}
                        >
                          Delete
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </>
        )}

        <Well className="mt-3">
          Disable a source to pause collection and keep its history. Deleting a built-in calendar removes its health record, which the next run can recreate.
        </Well>
      </Panel>

      {confirmingDelete && (
        <ImpactDialog
          open
          type="source"
          ids={[confirmingDelete.id]}
          title={`Delete “${confirmingDelete.name}”?`}
          actionLabel="Delete source"
          onCancel={() => setConfirmingDelete(null)}
          onConfirm={force => destroy(confirmingDelete, force)}
        />
      )}
    </div>
  );
}
