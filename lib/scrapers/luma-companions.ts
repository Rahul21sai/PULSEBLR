import type { DiscoveredSource, ScrapeResult } from './core/types';

// The calendars are separate publishers. A successful user-group read
// cannot clear the health error on the company's conference directory.
export const LUMA_COMPANIONS = [
  { handle: 'cal-ZqWonlv0tsvDWiZ', label: 'MongoDB User Group Bengaluru', slug: 'mug-bengaluru', company: 'MongoDB' },
  { handle: 'cal-buKm7BdGFHuSFVe', label: 'Razorpay Rize', slug: 'razorpay-rize', company: 'Razorpay' },
  { handle: 'cal-9b03CQxSp3BXjMp', label: 'Null Bangalore Events', slug: 'nullblr', company: 'null Bangalore' },
  { handle: 'cal-ZPMFyDlOmQTCbo8', label: 'Airtribe', slug: 'airtribe-live', meetup: 'airtribe' },
] as const;

type Companion = typeof LUMA_COMPANIONS[number];
export type CompanionStatus = {
  label: Companion['label'];
  status: 'disabled' | 'deferred' | 'capped' | 'not loaded' | 'failed' | 'partial' | 'empty' | 'read';
  events: number;
};

/** Select persisted, due handles only. The runner applies its normal cap
 * once to the resulting list. A focused company sweep never reads unrelated
 * calendars, even when the database contains hundreds of discovered hosts. */
export function planLumaCalendars<T extends { handle: string }>(
  loaded: { due: DiscoveredSource[]; skipped: T[] },
  scope: 'all' | 'companies',
  enabled: (...keys: string[]) => boolean,
  companyPages: readonly { organizer: string; url: string; previousUrl?: string }[]
) {
  const companions = LUMA_COMPANIONS.filter(row => scope === 'all' || 'company' in row);
  const controls = new Map<string, boolean>();
  for (const row of companions) {
    const page = 'company' in row ? companyPages.find(page => page.organizer === row.company) : undefined;
    const original = 'meetup' in row
      ? enabled(row.meetup, 'https://www.meetup.com/' + row.meetup + '/')
      : !!page && enabled(page.url) && (!page.previousUrl || enabled(page.previousUrl));
    const slug = 'https://luma.com/' + row.slug;
    controls.set(row.handle, original && enabled(slug, slug + '/'));
  }
  function allowed(handle: string) {
    return (controls.get(handle) ?? scope === 'all') && enabled(handle, 'https://luma.com/calendar/' + handle);
  }
  const skipped = loaded.skipped.filter(row => allowed(row.handle));
  const deferred = new Set(skipped.map(row => row.handle));
  const unique = new Map<string, DiscoveredSource>();
  for (const row of loaded.due) {
    if (allowed(row.handle) && !deferred.has(row.handle)) unique.set(row.handle, row);
  }
  // Keep yield ordering among all remaining hosts. The four companions
  // still consume slots in the same budget and obey normal backoff.
  const due = [...unique.values()].sort((a, b) => Number(controls.has(b.handle)) - Number(controls.has(a.handle)));
  function summarize(scheduled: DiscoveredSource[], results: (ScrapeResult | null)[]): CompanionStatus[] {
    return companions.map(({ handle, label }) => {
      const index = scheduled.findIndex(row => row.handle === handle);
      const result = results[index];
      const events = result?.events.length ?? 0;
      let status: CompanionStatus['status'];
      if (!allowed(handle)) status = 'disabled';
      else if (deferred.has(handle)) status = 'deferred';
      else if (!unique.has(handle)) status = 'not loaded';
      else if (index < 0) status = 'capped';
      else if (!result || result.errors.length) status = events ? 'partial' : 'failed';
      else status = events ? 'read' : 'empty';
      return { label, status, events };
    });
  }
  return { due, skipped, summarize };
}
