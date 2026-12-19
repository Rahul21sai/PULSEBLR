'use client';

import { Fragment, useCallback, useEffect, useRef, useState, type ComponentProps } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { scheduledJobs } from '@/lib/admin/operations';
import { communitySources } from './source-entry';
import AppShell from '@/app/components/AppShell';
import { Banner, Button, ButtonLink } from '@/app/components/ui';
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

function SectionNav({ active, pending, running }: { active: Tab; pending?: number; running: boolean }) {
  const router = useRouter();
  const search = useSearchParams();
  const currentUrl = search.size ? '/admin?' + search : '/admin';
  return <nav className={styles.nav} aria-label="Admin sections">
    <div className={styles.navList}>
      {SECTIONS.map(([id, label, icon]) => <Fragment key={id}>
        {id === 'submissions' && <span className={styles.group}>Publishing</span>}
        {id === 'sources' && <span className={styles.group}>Operations</span>}
        <SectionLink href={active === id ? currentUrl : sectionUrl(id)}
          className={styles.navLink} aria-current={active === id ? 'page' : undefined}>
          <span className="material-symbols-outlined" aria-hidden="true">{icon}</span>{label}
          {id === 'submissions' && !!pending && <small>{num(pending)}</small>}
          {id === 'scraper' && running && <small>Running</small>}
        </SectionLink>
      </Fragment>)}
      <Link href="/companies" className={styles.companies}>
        <span className="material-symbols-outlined" aria-hidden="true">domain</span>Companies
      </Link>
    </div>
    <label className={styles.mobileNav}>Admin section
      <select value={active} onChange={event => {
        if (event.target.value === 'companies') { router.push('/companies'); return; }
        window.history.pushState(null, '', sectionUrl(event.target.value as Tab));
      }}>
        {SECTIONS.map(([id, label]) => <option key={id} value={id}>
          {label}{id === 'submissions' && pending ? ' (' + num(pending) + ')' : ''}{id === 'scraper' && running && ' (running)'}
        </option>)}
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
  // Keep the manual request and its result alive when switching admin sections.
  const scrape = useScraper(refresh);
  const showStats = tab === 'overview' || tab === 'sources' || tab === 'scraper';

  return <AppShell title="Admin">
    <div className={styles.workspace}>
      <header className={styles.heading}>
        <h1 tabIndex={-1} ref={heading}>{tab === 'overview' ? 'Admin dashboard' : label}</h1>
        {showStats && !accessDenied && <div className={styles.tools}>
          <Button size="sm" tone="quiet" icon="refresh" aria-label={loading ? 'Refreshing' : 'Refresh'} disabled={loading} onClick={refresh}>
            <span className={styles.refreshLabel}>{loading ? 'Refreshing…' : 'Refresh'}</span>
          </Button>
          {tab === 'overview' && <ButtonLink size="sm" icon="add" href="/add-event">Add event</ButtonLink>}
        </div>}
      </header>
      <SectionNav active={tab} pending={stats?.userEvents.pending} running={!!scrape.running} />
      <div className={styles.content} key={tab}>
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
          {tab === 'scraper' && <ScraperPanel stats={stats} scrape={scrape} refreshKey={refreshKey} />}
          {tab === 'users' && <EngagementPanel />}
          {tab === 'audit' && <AuditPanel onChanged={load} />}
        </>}
      </div>
    </div>
  </AppShell>;
}

function EventLookup() {
  return <form role="search" aria-label="Find a public event to manage" className={styles.lookup}
    onSubmit={event => {
      event.preventDefault();
      const q = String(new FormData(event.currentTarget).get('q') ?? '').trim();
      const params = new URLSearchParams({ tab: 'events', scope: 'all', q });
      window.history.pushState(null, '', '/admin?' + params);
    }}>
    <span className="material-symbols-outlined" aria-hidden="true">search</span>
    <input type="search" name="q" minLength={MIN_SEARCH_CHARS} maxLength={MAX_EVENT_SEARCH_LENGTH}
      aria-label="Find public events by title, organiser or venue" placeholder="Find a public event" />
    <Button tone="quiet" size="sm" type="submit">Search</Button>
  </form>;
}

function SourceHealth({ sources }: { sources: SourcesData }) {
  const checked = new Set(sources.rows.filter(source => source.lastScrapedAt).map(source => source.url));
  const chaptersChecked = communitySources.filter(calendar => checked.has(calendar.url)).length;
  const groups = [
    { id: 'producing', name: 'Producing', value: sources.producing },
    { id: 'quiet', name: 'Last run empty', value: sources.quiet },
    { id: 'never', name: 'Never checked', value: sources.never },
  ];
  return <Panel title="Source coverage"
    subtitle={sources.lastScrapedAt ? 'Latest source check ' + relativeTime(sources.lastScrapedAt) : 'No source activity yet'}
    action={<SectionLink href={sectionUrl('sources')} className={styles.manage}>All {num(sources.total)}</SectionLink>}>
    {sources.total > 0 && <div className={styles.distribution} aria-hidden="true">
      {groups.map(group => <span key={group.id} style={{ flex: group.value }} data-status={group.id} />)}
    </div>}
    <ul className={styles.coverage}>
      {groups.map(group => <li key={group.id}>
        <SectionLink href={'/admin?tab=sources&health=' + group.id}>
          <span data-status={group.id} />{group.name}<strong>{num(group.value)}</strong>
        </SectionLink>
      </li>)}
    </ul>
    <SectionLink href="/admin?tab=sources&health=communities" className={styles.manage}>
      Community calendars · {chaptersChecked} of {communitySources.length} checked
    </SectionLink>
  </Panel>;
}

function Overview({ stats, loading, refreshKey }: { stats: Stats | null; loading: boolean; refreshKey: number }) {
  const queues = [
    { title: 'Submissions', detail: 'Decide which events to publish', href: sectionUrl('submissions'), count: stats?.userEvents.pending },
    { title: 'Quiet sources', detail: 'Enabled feeds with six or more empty runs', href: '/admin?tab=sources&health=needsReview', count: stats?.sources.rows.filter(needsSourceReview).length },
    { title: 'Possible duplicates', detail: 'Compare dates, venues and organisers', href: '/admin?tab=quality&section=duplicates' },
    { title: 'Spotlight', detail: 'Review upcoming editorial picks', href: '/admin?tab=quality&section=spotlight', count: stats?.events.spotlit },
  ];

  return <div className={styles.overview}>
    <EventLookup />
    {stats ? <dl className={styles.metrics} aria-label="App activity">
      <div><dt>Upcoming tech events</dt><dd>{num(stats.events.tech)}</dd></div>
      <div><dt>Public additions · 24h</dt><dd>{num(stats.events.addedToday)}</dd></div>
      <div><dt>Registered users</dt><dd>{num(stats.users.total)}</dd></div>
      <div><dt>Tracker entries</dt><dd>{num(stats.users.trackerEntries)}</dd></div>
    </dl> : loading && <StatSkeletons />}
    <div className={styles.workList}>
      <Panel title="Review queue" action={<SectionLink href={sectionUrl('quality')} className={styles.manage}>Feed quality</SectionLink>}>
        <ul>{queues.map(item => <li key={item.href}>
          <SectionLink className={styles.queueLink} href={item.href}>
            <span><strong>{item.title}</strong><small>{item.detail}</small></span>
            {'count' in item && <span className={styles.queueCount} aria-label={typeof item.count === 'number' ? undefined : 'Count unavailable'}>{num(item.count)}</span>}
            <span className="material-symbols-outlined" aria-hidden="true">chevron_right</span>
          </SectionLink>
        </li>)}</ul>
      </Panel>
      <OperationsHealth refreshKey={refreshKey} />
    </div>
    {stats && <>
      <div className={styles.workList}>
        <Panel title="Next tech events" action={<SectionLink href={sectionUrl('events')} className={styles.manage}>All events</SectionLink>}>
          {stats.nextUp.length === 0 ? <NoRows>No upcoming public tech events.</NoRows> :
            <ul className={styles.upcoming}>{stats.nextUp.map(event => <li key={event.id}>
              <Link href={'/events/' + event.id}>
                <time dateTime={event.startDateTime}><strong>{dayLabelIST(event.startDateTime)}</strong><span>{event.startTimeKnown === false ? 'Time TBA' : timeIST(event.startDateTime) + ' IST'}</span></time>
                <span className={styles.eventInfo}><strong>{event.title}</strong>
                  {(event.organizer || event.venue) && <small>{[event.organizer, event.venue].filter(Boolean).join(' · ')}</small>}
                </span>
              </Link>
              <SectionLink href={'/admin?tab=events&eventId=' + event.id} aria-label={'Manage ' + event.title} className={styles.manage}>Manage</SectionLink>
            </li>)}</ul>}
        </Panel>
        <div className={styles.coverageColumn}>
          <SourceHealth sources={stats.sources} />
          <Panel title="Upcoming by source" subtitle={num(stats.events.upcoming) + ' upcoming public events'}>
            {stats.sources.bySource.length ? <BarList items={stats.sources.bySource} /> : <NoRows>No sources with upcoming events.</NoRows>}
          </Panel>
        </div>
      </div>
      <details className={styles.breakdown}>
        <summary>Feed breakdown</summary>
        <p>{num(stats.events.total)} public events overall · {num(stats.events.tech)} upcoming tech · {num(stats.events.nonTech)} upcoming non-tech</p>
        {stats.events.withoutClusterKey > 0 && <p>{num(stats.events.withoutClusterKey)} public listings are missing their duplicate-matching key.</p>}
        <Panel title="Upcoming tech categories">{stats.categories.length ? <BarList items={stats.categories} /> : <NoRows>No categorised tech events.</NoRows>}</Panel>
      </details>
    </>}
  </div>;
}

/* ────────────────────────────── Scraper ────────────────────────────── */

type ScrapeMode = 'fast' | 'full';
type RunReport = {
  summary: { inserted: number; updated: number; merged: number; duplicates: number; pruned: number; durationMs: number };
  errorCount: number;
  publishedReviewIds: string[];
  sources: { sourceId: string; label: string; events: number; errors: number; review?: string[] }[];
};

function useScraper(onDone: () => void) {
  const [running, setRunning] = useState<ScrapeMode | null>(null);
  const [result, setResult] = useState<RunReport | null>(null);
  const [error, setError] = useState('');

  async function run(mode: ScrapeMode, prune: boolean) {
    if (running) return;
    setRunning(mode);
    setResult(null);
    setError('');
    try {
      const res = await fetch('/api/scrape', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // A fast sweep skips sources. Never mark their listings stale from that partial run.
        body: JSON.stringify({ fast: mode === 'fast', prune: mode === 'full' && prune }),
      });
      if (!res.ok) {
        setError(res.status === 401 || res.status === 403 ? 'Sign in again with an admin account.'
          : res.status === 503 ? 'Admin access is unavailable. Check the server allowlist.'
            : 'The scraper could not finish. Check the source activity before retrying.');
        return;
      }
      const { summary, errorCount, sources, publishedReviewIds = [] } = await res.json() as RunReport;
      if (!summary || !Array.isArray(sources)) {
        setError('The server returned an incomplete report. Check source activity before retrying.');
        return;
      }
      setResult({ summary, errorCount, publishedReviewIds, sources: sources.sort((a, b) => b.errors - a.errors || b.events - a.events) });
      onDone();
    } catch {
      setError('The connection ended before a report arrived. Check source activity before retrying.');
    } finally {
      setRunning(null);
    }
  }

  return { running, result, error, run };
}

function ScraperPanel({ stats, scrape, refreshKey }: {
  stats: Stats | null;
  scrape: ReturnType<typeof useScraper>;
  refreshKey: number;
}) {
  const [mode, setMode] = useState<ScrapeMode>('fast');
  const [prune, setPrune] = useState(false);
  const { running, result, error, run } = scrape;
  const { summary } = result ?? {};

  return (
    <div className="space-y-5">
      <Panel title="Manual scrape" subtitle={'The daily GitHub workflow runs at ' + scheduledJobs.scrape.schedule + '.'}
        action={<SectionLink href="/admin?tab=sources&health=communities" className={styles.manage}>Community calendars</SectionLink>}>
        <fieldset className={styles.runModes} disabled={!!running}>
          <legend className="sr-only">Scraper mode</legend>
          <label>
            <input type="radio" name="mode" checked={(running ?? mode) === 'fast'}
              onChange={() => { setMode('fast'); setPrune(false); }} />
            <span><strong>Fast scrape</strong><small>Skip Eventbrite and the company page sweep. Keep older records.</small></span>
          </label>
          <label>
            <input type="radio" name="mode" checked={(running ?? mode) === 'full'} onChange={() => setMode('full')} />
            <span><strong>Full scrape</strong><small>Include those sources. Large runs can exceed the five-minute web limit.</small></span>
          </label>
        </fieldset>
        {mode === 'full' && !running && <label className={styles.prune}>
          <input type="checkbox" checked={prune} onChange={event => setPrune(event.target.checked)} />
          Delete stale, unreferenced listings after this run
        </label>}
        <div className={styles.runActions}>
          <Button icon="sync" disabled={!!running} onClick={() => { void run(mode, prune); setPrune(false); }}>
            {running ? 'Running…' : mode === 'fast' ? 'Start fast scrape' : prune ? 'Run and delete stale listings' : 'Start full scrape'}
          </Button>
          <SectionLink className={styles.manage} href="/admin?tab=sources&health=needsReview">Review quiet sources</SectionLink>
        </div>
        {running && <p className="ty-meta mt-2" role="status">Check back here after visiting another admin section.</p>}
        {error && <div className="mt-3"><Banner tone="error">{error}</Banner></div>}
        {result && summary && <div className="mt-3">
          <Banner tone={result.errorCount ? 'info' : 'ok'}>
            Finished in {Math.round(summary.durationMs / 1000)}s · {num(summary.inserted)} added · {num(summary.updated)} updated · {num(summary.merged)} merged · {num(summary.duplicates)} duplicates · {num(summary.pruned)} pruned · {num(result.errorCount)} errors
          </Banner>
          {result.publishedReviewIds.length > 0 && <details className={styles.breakdown} open>
            <summary>Review {result.publishedReviewIds.length} published events with unavailable links</summary>
            <p className="ty-meta">Check whether the event was cancelled or registration simply closed. No listings were removed by this check.</p>
            {result.publishedReviewIds.map((id, index) =>
              <SectionLink key={id} className={styles.manage} href={'/admin?tab=events&eventId=' + id}>
                Review listing {index + 1}
              </SectionLink>
            )}
          </details>}
          <details className={styles.breakdown}>
            <summary>Source results before filtering</summary>
            <table className={styles.results}>
              <thead><tr><th scope="col">Source</th><th scope="col">Found</th><th scope="col">Issues</th><th scope="col">Review</th></tr></thead>
              <tbody>{result.sources.map(source => <tr key={source.sourceId}>
                <td>{source.label}</td><td>{num(source.events)}</td><td>{num(source.errors)}</td><td>{num(source.review?.length)}</td>
              </tr>)}</tbody>
            </table>
            {result.sources.map(source => !!source.review?.length &&
              <div key={source.sourceId} className="mt-3 break-words text-sm text-[var(--ink-2)]">
                <strong>{source.label}</strong>
                {source.review.map(item => <p key={item}>{item}</p>)}
              </div>)}
          </details>
        </div>}
      </Panel>
      <Panel title="Targeted runs" subtitle="Open GitHub Actions and select Run workflow."
        action={<ButtonLink external size="sm" tone="secondary" icon="open_in_new"
          href={`https://github.com/Rahul21sai/PULSEBLR/actions/workflows/${scheduledJobs.scrape.file}`}>Open workflow</ButtonLink>}>
        <dl className={styles.targets}>
          <div><dt>Community calendars</dt><dd>Select “Only verified community calendars and local groups (no pruning)” to check local chapters and keep older listings.</dd></div>
          <div><dt>Company or venue</dt><dd>Enter an organisation, hotel or convention centre to focus the search.</dd></div>
          <div><dt>Public source audit</dt><dd>Select “Audit public sources without MongoDB or model calls” to check coverage without importing events.</dd></div>
          <div><dt>Claude gateway check</dt><dd>Select “Verify Claude gateway on one batch of up to 15 public events (no ingestion)” to test classification without importing events.</dd></div>
        </dl>
      </Panel>
      <div className={styles.workList}>
        {stats && <SourceHealth sources={stats.sources} />}
        <OperationsHealth refreshKey={refreshKey} />
      </div>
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
  const search = useSearchParams();
  const selectedId = search.get('eventId');
  const [q, setQ] = useState(() => (search.get('q') ?? '').slice(0, MAX_EVENT_SEARCH_LENGTH));
  const requestedScope = search.get('scope');
  const scope: EventScope = requestedScope === 'all' || requestedScope === 'other' ? requestedScope : 'tech';
  const requestedPage = Number(search.get('page'));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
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

  function filterEvents(nextTerm: string, nextScope: EventScope, nextPage = 1) {
    setQ(nextTerm);
    setExpandedId(null);
    const params = new URLSearchParams({ tab: 'events', scope: nextScope });
    if (nextTerm.trim()) params.set('q', nextTerm.trim());
    if (nextPage > 1) params.set('page', String(nextPage));
    window.history.replaceState(null, '', '/admin?' + params);
  }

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
    <Panel title={selectedId !== null ? 'Selected public event' : 'Upcoming and ongoing events'}
      action={<Link href="/add-event" className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--accent)] hover:underline">Add manually</Link>}>
      {selectedId !== null ? (
        <Link href="/admin?tab=events" className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--accent)] hover:underline">Browse events</Link>
      ) : <>
        <label className="relative mb-2 block">
          <span className="sr-only">Search events</span>
          <span aria-hidden="true" className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-[var(--ink-2)]">search</span>
          <input type="search" value={q} maxLength={MAX_EVENT_SEARCH_LENGTH}
            onChange={e => filterEvents(e.target.value, scope)}
            placeholder="Search by title, organiser or venue"
            className="h-11 w-full r-touch bg-[var(--surface)] pl-9 pr-3 text-base shadow-[inset_0_0_0_1px_var(--rule)] focus:outline-2 focus:outline-[var(--accent)]" />
        </label>
        <div className="mb-2 flex flex-wrap items-center gap-1" role="group" aria-label="Event type">
          {([['tech', 'Tech only'], ['other', 'Non-tech'], ['all', 'All']] as const).map(([id, label]) => (
            <Button key={id} size="sm" tone={scope === id ? 'primary' : 'quiet'} className="min-h-11"
              aria-pressed={scope === id} onClick={() => filterEvents(q, id)}>{label}</Button>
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
            <Button size="sm" tone="quiet" className="min-h-11" disabled={data.page <= 1} onClick={() => filterEvents(q, scope, data.page - 1)}>Previous</Button>
            <span className="ty-meta">Page {data.page} of {Math.ceil(data.total / data.pageSize)}</span>
            <Button size="sm" tone="quiet" className="min-h-11" disabled={data.page * data.pageSize >= data.total} onClick={() => filterEvents(q, scope, data.page + 1)}>Next</Button>
          </nav>}
        </>}
      {editingId && <div className={styles.editor}>
        <EditEventModal eventId={editingId} onClose={() => setEditingId(null)}
          onSaved={title => { setEditingId(null); setNote({ ok: true, text: 'Saved “' + title + '”.' }); refresh(); }} />
      </div>}
      {confirming && <ImpactDialog open type="event" ids={[confirming._id]} title={'Delete “' + confirming.title + '”?'}
        actionLabel="Delete event" onCancel={() => setConfirming(null)} onConfirm={force => {
          setConfirming(null);
          void mutate('/api/admin/events/' + confirming._id + (force ? '?force=true' : ''), 'DELETE', null,
            'Removed “' + confirming.title + '”. You can restore it from the audit log.');
        }} />}
    </Panel>
  );
}
