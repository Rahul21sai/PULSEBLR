import { TOPIC_CHOICES } from './relevance';
import { buildEventFilter, buildSort, MIN_SEARCH_CHARS, resolveWindow, writeCompanyFilter } from './query';

/** Only reader-facing inputs. Personal filters and moderation flags have no public representation. */
export type DirectorySearch = Record<string, string | string[] | undefined>;
export const DIRECTORY_PAGE_SIZE = 12;
export const DIRECTORY_QUERY_LIMIT = 100;

function first(value: DirectorySearch[string], limit = 120) {
  return (Array.isArray(value) ? value[0] : value)?.replaceAll('\0', '').trim().slice(0, limit) ?? '';
}

function oneOf<T extends string>(value: DirectorySearch[string], choices: readonly T[]): T | '' {
  const selected = first(value);
  return choices.find(option => option === selected) ?? '';
}

export function readDirectorySearch(input: DirectorySearch) {
  const rawPage = first(input.page);
  return {
    q: first(input.q, DIRECTORY_QUERY_LIMIT),
    when: oneOf(input.when, ['today', 'tomorrow', 'weekend', 'week', 'month'] as const),
    area: first(input.area),
    category: oneOf(input.category, TOPIC_CHOICES),
    company: first(input.companyName) || first(input.company),
    format: oneOf(input.format, ['offline', 'online', 'hybrid'] as const),
    tier: oneOf(input.tier, ['flagship'] as const),
    isFree: oneOf(input.isFree, ['true'] as const),
    sort: oneOf(input.sort, ['popular', 'newest', 'connections', 'soonest'] as const),
    page: /^[1-9]\d{0,4}$/.test(rawPage) ? Number(rawPage) : 1,
  };
}
export type DirectoryFilters = ReturnType<typeof readDirectorySearch>;

export function directoryHref({ company, page, ...filters }: DirectoryFilters) {
  const params = new URLSearchParams();
  if (company) writeCompanyFilter(params, [company]);
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  if (page > 1) params.set('page', String(page));
  return params.size ? '/events?' + params : '/events';
}

// MongoDB ORs bare words. A search for "Pitch Days" matched every listing that
// mentioned days. Require each word, in any order or indexed field. Preserve
// explicit quoted searches, exclusions, and the single-word prefix search.
function directorySearchTerm(q: string) {
  if (q.length < MIN_SEARCH_CHARS) return undefined;
  if (!/\s/.test(q) || /"|(?:^|\s)-\S/.test(q)) return q;
  const words = q.split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word));
  return words.length > 1 ? words.map(word => '"' + word + '"').join(' ') : q;
}

export function publicDirectoryQuery(filters: DirectoryFilters, now = new Date()) {
  const dates = filters.when ? resolveWindow(filters.when) : null;
  const filter = buildEventFilter({
    techOnly: true, includeOngoing: true,
    q: directorySearchTerm(filters.q),
    category: filters.category ? [filters.category] : undefined,
    company: filters.company ? [filters.company] : undefined,
    area: filters.area ? [filters.area] : undefined,
    format: filters.format || undefined,
    tier: filters.tier ? [filters.tier] : undefined,
    isFree: filters.isFree ? true : undefined,
    // Keep the normal upcoming/ongoing guard for a window beginning earlier today.
    from: dates && dates.from > now ? dates.from : undefined,
    to: dates?.to,
  }, null, now);
  const sort = { ...buildSort(filters.sort || 'connections', Boolean(filter.$text)), _id: 1 as const };
  return { filter, sort };
}
