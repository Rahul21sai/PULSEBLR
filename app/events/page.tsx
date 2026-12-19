import { loginHref } from '@/lib/auth-callback-url';
import { redirect } from 'next/navigation';
import { getCurrentUserId } from '@/lib/auth-helpers';
import { GuestEventPicks } from '../components/GuestEventPreview';
import type { Metadata } from 'next';
import Link from 'next/link';

import { absoluteUrl } from '@/lib/canonical-origin';
import { DIRECTORY_PAGE_SIZE, directoryHref, publicDirectoryQuery, readDirectorySearch,
  type DirectoryFilters as Filters, type DirectorySearch } from '@/lib/events/public-directory';
import { buildEventFilter, FEED_SELECT } from '@/lib/events/query';
import { TOPIC_CHOICES } from '@/lib/events/relevance';
import { toFeedEvents } from '@/lib/events/serialize';
import { errorLogLine } from '@/lib/http/errors';
import Event from '@/lib/models/Event';
import connectDB from '@/lib/mongodb';
import AppShell from '../components/AppShell';
import GuestDirectoryView from '../components/GuestDirectoryView';
import ViewerEventRows from '../topics/ViewerEventRows';
import DirectoryFilters from './DirectoryFilters';
import '../discovery.css';
import styles from './directory.module.css';

type Props = { searchParams: Promise<DirectorySearch> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const filters = readDirectorySearch(await searchParams);
  const title = 'Browse Bengaluru tech events | PulseBLR';
  const description = 'Preview Bengaluru tech events. Sign in to browse all dates, find matches with Ask Pulse and open registration links.';
  const url = absoluteUrl('/events');
  return {
    title, description, alternates: { canonical: url },
    ...(directoryHref(filters) !== '/events' && { robots: { index: false, follow: true } }),
    openGraph: { title, description, url, type: 'website', siteName: 'PulseBLR',
      images: [{ url: absoluteUrl('/brand/cover'), width: 1200, height: 630 }] },
  };
}

function values(items: unknown[]) {
  return items.filter((item): item is string => typeof item === 'string' && !!item.trim())
    .sort((a, b) => a.localeCompare(b, 'en-IN'));
}

async function getDirectory(filters: Filters) {
  const now = new Date();
  const { filter, sort } = publicDirectoryQuery(filters, now);
  // Options stay stable between searches and share the same public visibility rules.
  const available = buildEventFilter({ techOnly: true, includeOngoing: true }, null, now);
  await connectDB();
  const [total, areas, categories] = await Promise.all([
    Event.countDocuments(filter).maxTimeMS(8000),
    Event.distinct('area', available).maxTimeMS(8000),
    Event.distinct('category', available).maxTimeMS(8000),
  ]);
  const pages = Math.max(1, Math.ceil(total / DIRECTORY_PAGE_SIZE));
  const page = Math.min(filters.page, pages);
  const offset = (page - 1) * DIRECTORY_PAGE_SIZE;
  const rows = total ? await Event.find(filter).select(FEED_SELECT).sort(sort)
    .skip(offset).limit(DIRECTORY_PAGE_SIZE).maxTimeMS(8000).lean() : [];
  return { events: toFeedEvents(rows), total, areas: values(areas), categories: values(categories).filter(c => TOPIC_CHOICES.includes(c)), page, pages, offset };
}

function PageLinks({ page, pages, filters }: { page: number; pages: number; filters: Filters }) {
  if (pages < 2) return null;
  return (
    <nav className={styles.pages} aria-label="Event pages">
      {page > 1 && <Link rel="prev" prefetch={false} href={directoryHref({ ...filters, page: page - 1 })}>
        <span aria-hidden="true">←</span> Previous
      </Link>}
      <span>Page {page} of {pages}</span>
      {page < pages && <Link rel="next" prefetch={false} href={directoryHref({ ...filters, page: page + 1 })}>
        Next <span aria-hidden="true">→</span>
      </Link>}
    </nav>
  );
}

export default async function EventDirectory({ searchParams }: Props) {
  const filters = readDirectorySearch(await searchParams);
  const current = directoryHref(filters);
  if (!await getCurrentUserId()) {
    if (current !== '/events') redirect(loginHref(current));
    return <AppShell title="Events"><GuestDirectoryView /><GuestEventPicks directory /></AppShell>;
  }
  const results = await getDirectory(filters).catch(error => {
    console.error('Public event directory:', errorLogLine(error));
    return null;
  });
  return (
    <AppShell title="Events">
      <div className={styles.directory}>
        <header className={styles.heading}>
          <h1>Bengaluru tech events</h1>
          <Link href="/topics">Browse by topic <span aria-hidden="true">↗</span></Link>
        </header>
        {results ? (
          <>
            <DirectoryFilters key={current} filters={filters} categories={results.categories} areas={results.areas} />
            {results.events.length ? (
              <section aria-labelledby="directory-results">
                <h2 id="directory-results" className={styles.summary} aria-live="polite">
                  {results.total > DIRECTORY_PAGE_SIZE && <>{results.offset + 1}–{results.offset + results.events.length} of </>}
                  {results.total.toLocaleString('en-IN')} {results.total === 1 ? 'event' : 'events'}
                  <span>All times IST</span>
                </h2>
                <div className={styles.grid}>
                  <ViewerEventRows events={results.events} grid />
                </div>
                <PageLinks filters={filters} page={results.page} pages={results.pages} />
              </section>
            ) : (
              <div className={styles.empty} role="status">
                <h2>No upcoming events match these filters</h2>
                <Link href="/events">Browse all events</Link>
              </div>
            )}
          </>
        ) : (
          <div className={styles.empty} role="alert">
            <h2>Events couldn’t load</h2>
            <p>Try again or read the <Link href="/digest">weekly digest</Link>.</p>
            {/* A new document request also works without client-side navigation. */}
            <form method="get" action="/events">
              {Array.from(new URLSearchParams(current.split('?')[1]), ([name, value]) =>
                <input key={name} type="hidden" name={name} value={value} />)}
              <button type="submit">Try again</button>
            </form>
          </div>
        )}
      </div>
    </AppShell>
  );
}
