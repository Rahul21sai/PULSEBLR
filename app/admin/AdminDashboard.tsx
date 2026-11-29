'use client';

import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { scheduledJobs } from '@/lib/admin/operations';
import AppShell from '@/app/components/AppShell';
import { Banner, Button, Field } from '@/app/components/ui';
import { relativeTime, dayLabelIST, timeIST } from '@/lib/format';
import SubmissionsPanel from './SubmissionsPanel';
import EngagementPanel from './EngagementPanel';
import FeedQualityPanel from './FeedQualityPanel';
import AuditPanel from './AuditPanel';
import SourcesPanel, { needsSourceReview, type SourcesData } from './SourcesPanel';
import ImpactDialog from './ImpactDialog';
import EditEventModal from './EditEventModal';
import { MAX_EVENT_SEARCH_LENGTH, MIN_SEARCH_CHARS, type EventScope } from '@/lib/admin/event-list';
import OperationsHealth from './OperationsHealth';
import { BarList, NoRows, Panel, StatSkeletons, num } from './AdminUI';
import styles from './admin-dashboard.module.css';

interface Stats {
  events: {
    total: number;
    upcoming: number;
    tech: number;
    nonTech: number;
    addedToday: number;
    withoutClusterKey: number;
    spotlit: number;
  };
  categories: Array<{ name: string; count: number }>;
  sources: SourcesData & { bySource: Array<{ name: string; count: number }> };
  users: { total: number; trackerEntries: number };
  userEvents: { private: number; pending: number };
  nextUp: Array<{
    id: string;
    title: string;
    startDateTime: string;
    startTimeKnown: boolean;
    venue: string | null;
    organizer: string | null;
    connectionScore: number | null;
    category: string[];
  }>;
}

const SECTIONS = [
  ['overview', 'Overview', 'dashboard'],
  ['submissions', 'Submissions', 'how_to_reg'],
  ['events', 'Events', 'event'],
  ['quality', 'Feed quality', 'rule'],
  ['sources', 'Sources', 'rss_feed'],
  ['scraper', 'Scraper', 'sync'],
  ['users', 'Users', 'group'],
  ['audit', 'Audit log', 'history'],
] as const;

type Tab = (typeof SECTIONS)[number][0];

function sectionUrl(tab: Tab) {
  return tab === 'overview' ? '/admin' : '/admin?tab=' + tab;
}

// Native history keeps open-in-new-tab and browser Back while switching the local panels.
function SectionLink({ href, children, ...props }: Omit<ComponentProps<'a'>, 'href'> & { href: string }) {
  return <a {...props} href={href} onClick={event => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (window.location.pathname + window.location.search !== href) window.history.pushState(null, '', href);
  }}>{children}</a>;
}

function SectionNav({ active }: { active: Tab }) {
  const router = useRouter();
  return <nav className={styles.nav} aria-label="Admin sections">
    <div className={styles.navList}>
      {SECTIONS.map(([id, label, icon]) => <SectionLink key={id} href={sectionUrl(id)}
        className={styles.navLink} aria-current={active === id ? 'page' : undefined}>
        <span className="material-symbols-outlined" aria-hidden="true">{icon}</span>{label}
      </SectionLink>)}
      <Link href="/companies" className={styles.companies}>
        <span className="material-symbols-outlined" aria-hidden="true">domain</span>Companies
      </Link>
    </div>
    <label className={styles.mobileNav}>Admin section
      <select value={active} onChange={event => {
        if (event.target.value === 'companies') { router.push('/companies'); return; }
        window.history.pushState(null, '', sectionUrl(event.target.value as Tab));
      }}>
        {SECTIONS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        <option value="companies">Companies directory</option>
      </select>
    </label>
  </nav>;
}

export default function AdminDashboard() {
  const search = useSearchParams();
  const [tab, label] = SECTIONS.find(([id]) => id === search.get('tab')) ?? SECTIONS[0];
  const previousTab = useRef(tab);
  const heading = useRef<HTMLHeadingElement>(null);
  const request = useRef<AbortController | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [accessDenied, setAccessDenied] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (previousTab.current === tab) return;
    previousTab.current = tab;
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [tab]);

  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/admin/stats', { cache: 'no-store', signal: controller.signal });
      if (!response.ok) {
        if (controller.signal.aborted) return;
        setStats(null);
        const signInRequired = response.status === 401 || response.status === 403;
        setAccessDenied(signInRequired || response.status === 503);
        setError(signInRequired ? 'Sign in with an admin account to use this dashboard.'
          : response.status === 503 ? 'Admin access is unavailable. Check the server allowlist.'
            : 'Dashboard totals are unavailable. Try refreshing.');
        return;
      }
      const nextStats = await response.json() as Stats;
      if (!controller.signal.aborted) {
        setStats(nextStats);
        setAccessDenied(false);
      }
    } catch {
      if (!controller.signal.aborted) {
        setStats(null);
        setError('Dashboard totals are unavailable. Try refreshing.');
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => { window.clearTimeout(timer); request.current?.abort(); };
  }, [load]);

  const refresh = () => { setRefreshKey(value => value + 1); void load(); };
  const showStats = tab === 'overview' || tab === 'sources' || tab === 'scraper';

  return <AppShell title="Admin">
    <div className={styles.workspace}>
      <header className={styles.heading}>
        <h1 tabIndex={-1} ref={heading}>{tab === 'overview' ? 'Admin dashboard' : label}</h1>
        {showStats && !accessDenied && <Button tone="quiet" icon="refresh" aria-label={loading ? 'Refreshing' : 'Refresh'} disabled={loading} onClick={refresh}><span className={styles.refreshLabel}>{loading ? 'Refreshing…' : 'Refresh'}</span></Button>}
      </header>
      <SectionNav active={tab} />
      <div className={styles.content}>
        {error && (showStats || accessDenied) && <div className={styles.error}>
          <Banner tone="error">{error}</Banner>
          {accessDenied && <Button tone="quiet" disabled={loading} onClick={load}>Try again</Button>}
          {accessDenied && error.startsWith('Sign in') && <Link href={'/login?callbackUrl=' + encodeURIComponent('/admin' + (search.size ? '?' + search : ''))}>Sign in</Link>}
        </div>}
        {!accessDenied && <>
          {tab === 'overview' && <Overview stats={stats} loading={loading} refreshKey={refreshKey} />}
          {tab === 'submissions' && <SubmissionsPanel onChanged={load} />}
          {tab === 'events' && <EventsPanel onChanged={load} />}
          {tab === 'quality' && <FeedQualityPanel onChanged={load} />}
          {tab === 'sources' && (stats ? <SourcesPanel sources={stats.sources} onChanged={load} /> : loading && <StatSkeletons />)}
          {tab === 'scraper' && <ScraperPanel stats={stats} onDone={load} />}
          {tab === 'users' && <EngagementPanel />}
          {tab === 'audit' && <AuditPanel onChanged={load} />}
        </>}
      </div>
    </div>
  </AppShell>;
}

function Overview({ stats, loading, refreshKey }: { stats: Stats | null; loading: boolean; refreshKey: number }) {
  const quietSources = stats?.sources.rows.filter(needsSourceReview).length;
  const queues = [
    { title: 'Pending submissions', detail: 'Events awaiting a publishing decision', href: sectionUrl('submissions'), count: stats?.userEvents.pending },
    { title: 'Duplicate events', detail: 'Compare possible matches in the public feed', href: '/admin?tab=quality&section=duplicates' },
    { title: 'Quiet sources', detail: 'Enabled sources with six or more empty runs', href: '/admin?tab=sources&health=needsReview', count: quietSources },
  ];
  return <div className={styles.overview}>
    <div className={styles.workList}>
      <section className={styles.queue} aria-labelledby="review-queue">
        <h2 id="review-queue">Review queue</h2>
        <ul>{queues.map(item => <li key={item.href}>
          <SectionLink className={styles.queueLink} href={item.href}>
            <span><strong>{item.title}</strong><small>{item.detail}</small></span>
            {'count' in item && <span className={styles.queueCount} aria-label={typeof item.count === 'number' ? undefined : 'Count unavailable'}>{num(item.count)}</span>}
            <span className="material-symbols-outlined" aria-hidden="true">chevron_right</span>
          </SectionLink>
        </li>)}</ul>
      </section>
      <OperationsHealth refreshKey={refreshKey} />
    </div>
    {stats ? <>
      <section className={styles.activity} aria-labelledby="app-activity">
        <h2 id="app-activity">App activity</h2>
        <dl className={styles.metrics}>
          <div><dt>Upcoming tech events</dt><dd>{num(stats.events.tech)}</dd></div>
          <div><dt>Public events added in 24h</dt><dd>{num(stats.events.addedToday)}</dd></div>
          <div><dt>Registered users</dt><dd>{num(stats.users.total)}</dd></div>
          <div><dt>Tracker entries</dt><dd>{num(stats.users.trackerEntries)}</dd></div>
        </dl>
      </section>
      <section className={styles.upcoming} aria-labelledby="upcoming-events">
        <div className={styles.sectionTitle}><h2 id="upcoming-events">Next public tech events</h2>
          <SectionLink href={sectionUrl('events')}>Manage events</SectionLink></div>
        {stats.nextUp.length === 0 ? <NoRows>No upcoming public tech events.</NoRows> :
          <ul>{stats.nextUp.map(event => <li key={event.id}>
            <Link href={'/events/' + event.id}>
              <time dateTime={event.startDateTime}><strong>{dayLabelIST(event.startDateTime)}</strong><span>{event.startTimeKnown === false ? 'Time TBA' : timeIST(event.startDateTime) + ' IST'}</span></time>
              <span className={styles.eventInfo}><strong>{event.title}</strong>
                {(event.organizer || event.venue) && <small>{[event.organizer, event.venue].filter(Boolean).join(' · ')}</small>}
              </span>
            </Link>
          </li>)}</ul>}
      </section>
      <details className={styles.breakdown}>
        <summary>Feed breakdown</summary>
        <p>{num(stats.events.upcoming)} upcoming public events · {num(stats.events.total)} public events overall · {num(stats.events.spotlit)} upcoming spotlight pins</p>
        {stats.events.withoutClusterKey > 0 && <p>{num(stats.events.withoutClusterKey)} public listings are missing their duplicate-matching key.</p>}
        <div className={styles.charts}>
          <Panel title="Upcoming tech categories">{stats.categories.length ? <BarList items={stats.categories} /> : <NoRows>No categorised tech events.</NoRows>}</Panel>
          <Panel title="Upcoming events by source">{stats.sources.bySource.length ? <BarList items={stats.sources.bySource} /> : <NoRows>No sources with upcoming events.</NoRows>}</Panel>
        </div>
      </details>
    </> : loading && <StatSkeletons />}
  </div>;
}

/* ────────────────────────────── Scraper ────────────────────────────── */

function ScraperPanel({ stats, onDone }: { stats: Stats | null; onDone: () => void }) {
  const [running, setRunning] = useState<'fast' | 'full' | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function run(mode: 'fast' | 'full') {
    setRunning(mode);
    setResult(null);
    try {
      const res = await fetch('/api/scrape', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fast: mode === 'fast' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setResult({
          ok: false,
          text:
            res.status === 503
              ? 'Refused: ADMIN_EMAILS is not configured on the server.'
              : res.status === 401 || res.status === 403
                ? 'Refused: your session is not an admin.'
                : (data as { error?: string }).error || `Scrape failed (HTTP ${res.status}).`,
        });
        return;
      }
      const { summary, errorCount } = data;
      setResult({
        ok: true,
        text: summary
          ? `Scrape finished. ${num(summary.inserted)} inserted, ${num(summary.updated)} updated, ${num(summary.duplicates)} duplicates, ${num(errorCount)} errors.`
          : 'Scrape finished.',
      });
      onDone();
    } catch {
      setResult({
        ok: false,
        text: 'The request failed or timed out. A full run can exceed the request limit — use the CLI for that.',
      });
    } finally {
      setRunning(null);
    }
  }

  return (
    <div className="space-y-5">
      <Panel title="Run the scraper">
        <div className="flex flex-wrap gap-2.5">
          <Button tone="secondary" icon="bolt" disabled={running !== null} onClick={() => run('fast')}>
            {running === 'fast' ? 'Running…' : 'Fast scrape'}
          </Button>
          <Button tone="primary" icon="sync" disabled={running !== null} onClick={() => run('full')}>
            {running === 'full' ? 'Running…' : 'Full scrape'}
          </Button>
        </div>

        <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--ink-2)]">
          A fast scrape skips Eventbrite and the company-page sweep. The full scrape includes all adapters
          and can exceed the web request time limit. Its daily GitHub run is scheduled for {scheduledJobs.scrape.schedule}.
        </p>

        {result && (
          <div className="mt-3">
            <Banner tone={result.ok ? 'ok' : 'error'}>{result.text}</Banner>
          </div>
        )}
      </Panel>

      <Panel title="Last activity" subtitle="From per-source health records">
        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Field label="Last scrape">
            {stats?.sources.lastScrapedAt ? relativeTime(stats.sources.lastScrapedAt) : stats ? 'No activity recorded' : '—'}
          </Field>
          <Field label="Producing">{num(stats?.sources.producing)}</Field>
          <Field label="Quiet">{num(stats?.sources.quiet)}</Field>
          <Field label="Dead (6+ empty)">
            <span className={stats && stats.sources.dead > 0 ? 'text-[var(--live)]' : undefined}>
              {num(stats?.sources.dead)}
            </span>
          </Field>
        </dl>
        <p className="mt-3 text-[12.5px] text-[var(--ink-2)]">
          Review enabled sources with six or more empty runs in the <SectionLink className="font-semibold text-[var(--accent)] underline" href="/admin?tab=sources&health=needsReview">quiet sources queue</SectionLink>.
        </p>
      </Panel>
    </div>
  );
}

/* ────────────────────────────── Events ────────────────────────────── */

interface AdminEvent {
  _id: string;
  title: string;
  startDateTime: string;
  venue?: string;
  organizer?: string;
  source: string;
  isTechEvent?: boolean;
  category?: string[];
  connectionScore?: number;
  /** ISO string when this was pinned to the home page Spotlight. Absent/null = not pinned. */
  spotlightAt?: string | null;
}

interface EventResult {
  events: AdminEvent[];
  total: number;
  page: number;
  pageSize: number;
}

function EventsPanel({ onChanged }: { onChanged: () => void }) {
  const selectedId = useSearchParams().get('eventId');
  const [q, setQ] = useState('');
  const [scope, setScope] = useState<EventScope>('tech');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: EventResult; error?: string } | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string; auditId?: string } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<AdminEvent | null>(null);
  const term = q.trim();
  const tooShort = selectedId === null && term.length > 0 && term.length < MIN_SEARCH_CHARS;
  const query = selectedId !== null
    ? new URLSearchParams({ eventId: selectedId }).toString()
    : new URLSearchParams({ scope, q: term, page: String(page) }).toString();
  const key = revision + ':' + query;
  const current = result?.key === key ? result : null;
  const data = current?.data;

  useEffect(() => {
    if (tooShort) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/admin/events?' + query, { cache: 'no-store', signal: controller.signal });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data: EventResult = await res.json();
        if (!controller.signal.aborted) setResult({ key, data });
      } catch {
        if (!controller.signal.aborted) setResult({ key, error: 'Could not load events. Please try again.' });
      }
    }, term && selectedId === null ? 200 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, key, term, tooShort, selectedId]);

  function refresh() {
    setRevision(value => value + 1);
    onChanged();
  }

  async function mutate(url: string, method: string, body: Record<string, unknown> | null, message: string) {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      const response = await fetch(url, {
        method,
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(typeof json.error === 'string' ? json.error : 'The change could not be saved.');
      setNote({ ok: true, text: message, auditId: method === 'POST' ? undefined : json.auditId });
      refresh();
    } catch (err) {
      setNote({ ok: false, text: err instanceof Error ? err.message : 'Could not save the change.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Events" subtitle={selectedId !== null ? 'Selected public event' : 'Upcoming and ongoing public events'}
      action={<Link href="/add-event" className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--accent)] hover:underline">Add manually</Link>}>
      {selectedId !== null ? (
        <Link href="/admin?tab=events" className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--accent)] hover:underline">Browse events</Link>
      ) : <>
        <label className="relative mb-2 block">
          <span className="sr-only">Search events</span>
          <span aria-hidden="true" className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-[var(--ink-2)]">search</span>
          <input type="search" value={q} maxLength={MAX_EVENT_SEARCH_LENGTH}
            onChange={e => { setQ(e.target.value); setPage(1); }}
            placeholder="Search by title, organiser or venue"
            className="h-11 w-full r-touch bg-[var(--surface)] pl-9 pr-3 text-base shadow-[inset_0_0_0_1px_var(--rule)] focus:outline-2 focus:outline-[var(--accent)]" />
        </label>
        <div className="mb-2 flex flex-wrap items-center gap-1" role="group" aria-label="Event type">
          {([['tech', 'Tech only'], ['other', 'Non-tech'], ['all', 'All']] as const).map(([id, label]) => (
            <Button key={id} size="sm" tone={scope === id ? 'primary' : 'quiet'} className="min-h-11"
              aria-pressed={scope === id} onClick={() => { setScope(id); setPage(1); }}>{label}</Button>
          ))}
        </div>
      </>}
      {note && <Banner tone={note.ok ? 'ok' : 'error'}>
        <span className="flex flex-wrap items-center gap-2">{note.text}
          {note.ok && note.auditId && <Button size="sm" tone="quiet" disabled={busy}
            onClick={() => void mutate('/api/admin/audit/undo', 'POST', { id: note.auditId }, 'Change undone.')}>Undo</Button>}
        </span>
      </Banner>}
      {tooShort ? <NoRows>Enter at least {MIN_SEARCH_CHARS} characters to search.</NoRows>
        : current?.error ? <div className="space-y-2"><Banner tone="error">{current.error}</Banner>
          <Button size="sm" tone="quiet" onClick={() => setRevision(value => value + 1)}>Retry events</Button></div>
        : !data ? <p role="status" className="py-4 ty-meta">Loading events…</p>
        : data.total === 0 ? <NoRows>{selectedId !== null ? 'This event is unavailable.' : term ? 'No events match this search.' : 'No events in this view.'}</NoRows>
        : <>
          {selectedId === null && <p role="status" className="ty-meta my-3">
            {(data.page - 1) * data.pageSize + 1}–{(data.page - 1) * data.pageSize + data.events.length} of {data.total.toLocaleString()} {data.total === 1 ? 'event' : 'events'}
          </p>}
          <ul aria-label="Managed events" className="divide-y divide-[var(--rule)] border-y border-[var(--rule)]">
            {data.events.map(event => {
              const open = selectedId !== null || event._id === expandedId;
              const endpoint = '/api/admin/events/' + event._id;
              return <li key={event._id} className="py-3">
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <div className="min-w-0">
                    <Link href={'/events/' + event._id} className="ty-row-title block break-words leading-tight text-[var(--ink)] hover:underline">
                      {event.title}
                    </Link>
                    <p className="ty-meta mt-1 break-words">
                      {[dayLabelIST(event.startDateTime), event.source, event.organizer, event.spotlightAt && 'Spotlight'].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  {selectedId === null && <Button size="sm" tone="quiet" className="min-h-11 shrink-0" aria-expanded={open}
                    aria-label={'Manage ' + event.title}
                    onClick={() => setExpandedId(open ? null : event._id)}>Manage</Button>}
                </div>
                {open && <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button size="sm" tone="secondary" icon="edit" className="min-h-11" disabled={busy} aria-label={'Edit ' + event.title}
                    onClick={() => setEditingId(event._id)}>Edit</Button>
                  <Button size="sm" tone="quiet" className="min-h-11" disabled={busy} aria-pressed={!!event.spotlightAt}
                    aria-label={event.spotlightAt ? 'Remove ' + event.title + ' from the Spotlight' : 'Pin ' + event.title + ' to the Spotlight'}
                    onClick={() => void mutate(endpoint, 'PATCH', { spotlightAt: event.spotlightAt ? null : new Date().toISOString() },
                      event.spotlightAt ? 'Removed from Spotlight.' : 'Pinned to Spotlight.')}>{event.spotlightAt ? 'Unpin' : 'Pin to Spotlight'}</Button>
                  <Button size="sm" tone="quiet" className="min-h-11" disabled={busy}
                    onClick={() => void mutate(endpoint, 'PATCH', { isTechEvent: !event.isTechEvent },
                      event.isTechEvent ? 'Marked as non-tech.' : 'Marked as tech.')}>{event.isTechEvent ? 'Mark non-tech' : 'Mark tech'}</Button>
                  <Button size="sm" tone="danger" className="min-h-11" disabled={busy} aria-label={'Delete ' + event.title}
                    onClick={() => setConfirming(event)}>Delete</Button>
                </div>}
              </li>;
            })}
          </ul>
          {data.total > data.pageSize && <nav aria-label="Event list pages" className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <Button size="sm" tone="quiet" className="min-h-11" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>Previous</Button>
            <span className="ty-meta">Page {data.page} of {Math.ceil(data.total / data.pageSize)}</span>
            <Button size="sm" tone="quiet" className="min-h-11" disabled={data.page * data.pageSize >= data.total} onClick={() => setPage(data.page + 1)}>Next</Button>
          </nav>}
        </>}
      {editingId && <EditEventModal eventId={editingId} onClose={() => setEditingId(null)}
        onSaved={title => { setEditingId(null); setNote({ ok: true, text: 'Saved “' + title + '”.' }); refresh(); }} />}
      {confirming && <ImpactDialog open type="event" ids={[confirming._id]} title={'Delete “' + confirming.title + '”?'}
        actionLabel="Delete event" onCancel={() => setConfirming(null)} onConfirm={force => {
          setConfirming(null);
          void mutate('/api/admin/events/' + confirming._id + (force ? '?force=true' : ''), 'DELETE', null,
            'Removed “' + confirming.title + '”. You can restore it from the audit log.');
        }} />}
    </Panel>
  );
}
