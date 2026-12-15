'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { Suspense, useEffect, useState } from 'react';
import { COMPANY_SECTORS } from '@/lib/companies/registry';
import { writeCompanyFilter } from '@/lib/events/query';
import { fetchJson } from '@/lib/fetch-result';
import { dayLabelIST } from '@/lib/format';
import { GUEST_READ_TIMEOUT_MS } from '@/lib/guest-preview/limits';
import AppShell from '../components/AppShell';
import { Button, Chip, Skeleton } from '../components/ui';

interface CompanyRow {
  name: string;
  slug: string;
  sector: string;
  aliases?: string[];
  calendar?: string;
  presence?: keyof typeof presenceLabels;
  evidence?: string;
  upcoming: number;
  flagships: number;
  nextEventAt: string | null;
}

interface CompaniesResponse {
  companies: CompanyRow[];
  totals: { withEvents: number; inRegistry: number };
  unmatchedHosts: Array<{ name: string; events: number }>;
}

const filters = {
  all: 'All companies',
  events: 'With events',
  flagships: 'Flagships',
  calendars: 'Official calendars',
};

type View = keyof typeof filters;

const presenceLabels = {
  headquarters: 'Bengaluru HQ',
  office: 'Bengaluru office',
  listed: 'Local listing',
};

const PAGE_SIZE = 48;

const control = 'h-11 w-full min-w-0 r-touch bg-[var(--surface)] border border-[var(--control-border)] text-[16px] sm:text-[14px] focus-visible:outline-2 focus-visible:outline-[var(--accent)]';
const action = 'inline-flex min-h-11 items-center gap-1 text-[13px] font-semibold text-[var(--accent)] hover:underline';

function CompanyListing({ company, member, query }: { company: CompanyRow; member: boolean; query: string }) {
  // Company counts use public events only, even when the member has private plans.
  const params = new URLSearchParams();
  if (member) params.set('publicOnly', 'true');
  writeCompanyFilter(params, [company.name]);
  const feed = (member ? '/?' : '/events?') + params;
  const flagships = feed + '&tier=flagship';
  // Show why a brand search such as AWS returned its parent company.
  const matchedAlias = query && !company.name.toLowerCase().includes(query)
    ? company.aliases?.find(alias => alias.toLowerCase().includes(query))
    : null;

  return (
    <li className="flex min-w-0 flex-col gap-x-4 border-b border-[var(--rule)] py-4 transition-colors sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <h2 className="ty-row-title break-words text-[var(--ink)]">
          {company.name}
          {matchedAlias && <span className="ty-meta ml-2">{matchedAlias}</span>}
        </h2>
        <div className="ty-meta flex flex-wrap items-center gap-x-3">
          <span>{company.sector}</span>
          {company.presence && company.evidence && (
            <a href={company.evidence} target="_blank" rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1 hover:underline"
              aria-label={`${company.name} · ${presenceLabels[company.presence]} source, opens in a new tab`}>
              {presenceLabels[company.presence]}
              <span aria-hidden="true" className="material-symbols-outlined text-[14px]">north_east</span>
            </a>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 sm:w-[40%]">
        {company.upcoming ? (
          <Link href={feed} className={action}
            aria-label={`View ${company.name} events`} prefetch={false}>
            {company.upcoming} {company.upcoming === 1 ? 'event' : 'events'}
            {company.nextEventAt && <span className="font-medium text-[var(--ink-2)]"> · {dayLabelIST(company.nextEventAt)}</span>}
            <span aria-hidden="true" className="material-symbols-outlined text-[16px]">arrow_forward</span>
          </Link>
        ) : <span className="ty-meta mt-1 sm:mt-0">No upcoming events listed</span>}
        {company.flagships > 0 && (
          <Link href={flagships} className={action}
            aria-label={`View ${company.name} flagships`} prefetch={false}>
            {company.flagships} {company.flagships === 1 ? 'flagship' : 'flagships'}
          </Link>
        )}
      </div>
      <div className="sm:w-40 sm:text-right empty:hidden sm:empty:block">
        {company.calendar && (
          <a href={company.calendar} rel="noopener noreferrer" target="_blank" className={action}
            aria-label={`${company.name} official calendar, opens in a new tab`}>
            Official calendar
            <span aria-hidden="true" className="material-symbols-outlined text-[16px]">north_east</span>
          </a>
        )}
      </div>
    </li>
  );
}

function LoadingList() {
  return <div role="status" aria-label="Loading companies" className="grid gap-3">
    {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-16 w-full" />)}
  </div>;
}

function CompanyDirectory({ member }: { member: boolean }) {
  const params = useSearchParams();
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [sector, setSector] = useState(params.get('sector') ?? '');
  const [presence, setPresence] = useState(params.get('presence') ?? '');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [view, setView] = useState<View>(() => {
    const value = params.get('view');
    return value === 'events' || value === 'flagships' || value === 'calendars' ? value : 'all';
  });
  const [data, setData] = useState<CompaniesResponse | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<'timeout' | 'error' | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      setFailure('timeout');
    }, GUEST_READ_TIMEOUT_MS);
    async function load() {
      const result = await fetchJson<CompaniesResponse>('/api/companies?includeEmpty=true&techOnly=true', {
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (controller.signal.aborted) return;
      if (result.kind === 'ok' && Array.isArray(result.data?.companies)
          && Array.isArray(result.data.unmatchedHosts)
          && Number.isSafeInteger(result.data.totals?.withEvents)
          && Number.isSafeInteger(result.data.totals?.inRegistry)) {
        setData(result.data);
      } else setFailure('error');
    }
    void load();
    return () => { clearTimeout(timer); controller.abort(); };
  }, [attempt]);

  // Keep company links from event details working even for quiet organisers.
  useEffect(() => {
    const next = new URLSearchParams();
    if (search) next.set('q', search);
    if (sector) next.set('sector', sector);
    if (presence) next.set('presence', presence);
    if (view !== 'all') next.set('view', view);
    const url = window.location.pathname + (next.size ? '?' + next : '') + window.location.hash;
    window.history.replaceState(null, '', url);
  }, [search, sector, presence, view]);

  if (failure) return <div role="status" className="mt-6">
    <p className="ty-body mb-3">
      {failure === 'timeout' ? 'The company directory took too long to load.' : 'Couldn’t load the company directory.'}
    </p>
    <Button tone="quiet" onClick={() => { setFailure(null); setAttempt(value => value + 1); }}>Try again</Button>
  </div>;
  if (!data) return <LoadingList />;

  const query = search.trim().toLowerCase();
  const matches = data.companies.filter(company => {
    if (sector && company.sector !== sector) return false;
    if (presence === 'local' && !company.presence) return false;
    if (presence && presence !== 'local' && company.presence !== presence) return false;
    return !query || [company.name, ...(company.aliases ?? [])].some(name => name.toLowerCase().includes(query));
  });
  const groups = {
    all: matches,
    events: matches.filter(company => company.upcoming > 0),
    flagships: matches.filter(company => company.flagships > 0),
    calendars: matches.filter(company => company.calendar),
  };
  const visible = groups[view];
  return <>
    <p className="ty-meta mb-5">
      {data.totals.withEvents} of {data.totals.inRegistry} companies have public tech events in Bengaluru.
    </p>
    <div className="grid grid-cols-2 gap-2 md:grid-cols-[1fr_auto_auto]">
      <label className="relative col-span-2 min-w-0 md:col-span-1">
        <span aria-hidden="true" className="material-symbols-outlined pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[19px] text-[var(--ink-2)]">search</span>
        <input type="search" value={search} onChange={event => { setSearch(event.target.value); setLimit(PAGE_SIZE); }}
          aria-label="Search by company or brand" placeholder="Search by company or brand"
          className={control + ' pl-10 pr-3 placeholder:text-[var(--ink-2)]'} />
      </label>
      <select aria-label="Filter by sector" value={sector} onChange={event => { setSector(event.target.value); setLimit(PAGE_SIZE); }}
        className={control + ' cursor-pointer px-3'}>
        <option value="">All sectors</option>
        {COMPANY_SECTORS.map(name => <option key={name} value={name}>{name}</option>)}
      </select>
      <select aria-label="Filter by Bengaluru presence" value={presence}
        onChange={event => { setPresence(event.target.value); setLimit(PAGE_SIZE); }}
        className={control + ' cursor-pointer px-3'}>
        <option value="">Any presence</option>
        <option value="local">All local employers</option>
        {Object.entries(presenceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>
    <div role="group" aria-label="Company listings" className="mt-3 mb-4 flex flex-wrap gap-2">
      {(Object.keys(filters) as View[]).map(key => (
        <Chip key={key} pressed={view === key} count={groups[key].length}
          onClick={() => { setView(key); setLimit(PAGE_SIZE); }}>{filters[key]}</Chip>
      ))}
    </div>
    <p role="status" className="sr-only">{visible.length} matching companies</p>
    {visible.length ? (
      <ul className="border-t border-[var(--rule)]">
        {visible.slice(0, limit).map(company => <CompanyListing key={company.slug} company={company}
          member={member} query={query} />)}
      </ul>
    ) : (
      <div className="border-t border-[var(--rule)] py-10 text-center">
        <p className="ty-body mx-auto mb-3">No companies match these filters.</p>
        <Button tone="secondary" onClick={() => {
          setSearch('');
          setSector('');
          setPresence('');
          setView('all');
          setLimit(PAGE_SIZE);
        }}>
          Clear filters
        </Button>
      </div>
    )}
    {visible.length > limit && (
      <Button tone="secondary" className="mt-5" onClick={() => setLimit(value => value + PAGE_SIZE)}>
        Show more companies ({visible.length - limit} remaining)
      </Button>
    )}
    {!query && !sector && !presence && view === 'all' && data.unmatchedHosts.length > 0 && (
      <section className="mt-8">
        <h2 className="mb-3 font-semibold">Other event organisers</h2>
        <ul className="flex flex-wrap gap-2">
          {data.unmatchedHosts.map(host => <li key={host.name} className="pill pill-quiet max-w-full">
            <span className="truncate">{host.name}</span>
            <span className="tnum ml-1 text-[var(--ink-2)]">{host.events}</span>
          </li>)}
        </ul>
      </section>
    )}
  </>;
}

export default function CompaniesPage() {
  const { data: session } = useSession();
  const member = Boolean(session?.user?.id);
  return (
    <AppShell title="Companies">
      <div className="mx-auto max-w-[1056px] px-4 pt-6 md:px-8">
        <Link href={member ? '/' : '/events'} className={action}>
          <span aria-hidden="true" className="material-symbols-outlined text-[17px]">arrow_back</span>
          Discover events
        </Link>
        <h1 className="ty-section mb-2">Companies</h1>
        <Suspense fallback={<LoadingList />}><CompanyDirectory member={member} /></Suspense>
      </div>
    </AppShell>
  );
}
