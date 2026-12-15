'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import {
  DIRECTORY_QUERY_LIMIT, directoryHref, readDirectorySearch, type DirectoryFilters as Values,
} from '@/lib/events/public-directory';
import { MIN_SEARCH_CHARS } from '@/lib/events/query';
import styles from './directory.module.css';

function options(values: string[], current: string) {
  return (current && !values.includes(current) ? [current, ...values] : values)
    .map(value => <option key={value} value={value}>{value}</option>);
}

export default function DirectoryFilters({ filters, areas, categories }: {
  filters: Values; areas: string[]; categories: string[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const filtered = directoryHref({ ...filters, page: 1 }) !== '/events';
  const shortSearch = filters.q && filters.q.length < MIN_SEARCH_CHARS;
  return (
    <form className={styles.filters} action="/events" method="get" role="search" aria-label="Find events"
      aria-busy={pending} onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const next = readDirectorySearch(Object.fromEntries(
          Array.from(data.entries(), ([key, value]) => [key, String(value)])
        ));
        start(() => router.push(directoryHref(next), { scroll: false }));
      }} onChange={event => {
        const field = event.target;
        if (field instanceof HTMLSelectElement || (field instanceof HTMLInputElement && field.type === 'checkbox')) {
          event.currentTarget.requestSubmit();
        }
      }}>
      {filters.company && (
        <div className={styles.company}>
          <input type="hidden" name="companyName" value={filters.company} />
          <Link href={directoryHref({ ...filters, company: '', page: 1 })}
            aria-label={`Remove company filter for ${filters.company}`}>
            {filters.company} <span aria-hidden="true">×</span>
          </Link>
        </div>
      )}
      <div className={styles.searchLine}>
        <label className={styles.search}>
          <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true" fill="none"
            stroke="currentColor" strokeLinecap="round" strokeWidth="1.8">
            <circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" />
          </svg>
          <input type="search" name="q" placeholder="Search events or hosts"
            aria-label="Search events, hosts or venues" defaultValue={filters.q}
            minLength={MIN_SEARCH_CHARS} maxLength={DIRECTORY_QUERY_LIMIT} />
        </label>
        <select name="when" defaultValue={filters.when} aria-label="Date">
          <option value="">All dates</option>
          <option value="today">Today</option>
          <option value="tomorrow">Tomorrow</option>
          <option value="weekend">This weekend</option>
          <option value="week">Next 7 days</option>
          <option value="month">Next 31 days</option>
        </select>
        <select name="category" defaultValue={filters.category} aria-label="Category">
          <option value="">Category</option>
          {options(categories, filters.category)}
        </select>
        <select name="area" defaultValue={filters.area} aria-label="Neighbourhood">
          <option value="">All areas</option>
          {options(areas, filters.area)}
        </select>
        <button className={styles.submit} type="submit" disabled={pending}>{pending ? 'Filtering…' : 'Search'}</button>
      </div>
      {shortSearch && <p role="status">Enter at least {MIN_SEARCH_CHARS} characters to search.</p>}
      <div className={styles.controls}>
        <select name="format" defaultValue={filters.format} aria-label="Attendance">
          <option value="">All formats</option>
          <option value="offline">In person</option>
          <option value="online">Online</option>
          <option value="hybrid">Hybrid</option>
        </select>
        <label className={styles.check}>
          <input type="checkbox" name="tier" value="flagship" defaultChecked={!!filters.tier} />Flagships
        </label>
        <label className={styles.check}>
          <input type="checkbox" name="isFree" value="true" defaultChecked={!!filters.isFree} />Free
        </label>
        {filtered && <Link className={styles.clear} href="/events" scroll={false}>Clear filters</Link>}
        <select className={styles.sort} name="sort" aria-label="Sort events" defaultValue={filters.sort === 'connections' ? '' : filters.sort}>
          <option value="">Best for connections</option>
          <option value="soonest">Soonest first</option>
          <option value="popular">Most popular</option>
          <option value="newest">Recently added</option>
        </select>
      </div>
    </form>
  );
}
