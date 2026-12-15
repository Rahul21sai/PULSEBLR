// Run with npx tsx scripts/diag-company-coverage.ts [--check-links] > coverage.csv
// Public, read-only inventory. Does not contact the search provider, model or DB.
import { load, type CheerioAPI } from 'cheerio';
import { BENGALURU_COMPANIES } from '../lib/companies/bengaluru';
import { COMPANIES, companySlug } from '../lib/companies/registry';
import { planFlagshipQueries } from '../lib/scrapers/flagship-search';
import { safeFetch } from '../lib/security/safe-fetch';

type Check = { state: string; text?: string; entries?: Set<string>; localRows?: Set<string> };
const city = /\b(?:bangalore|bengaluru)\b/i;

// Only compare full company fields. Investors and other names in a row
// (or a city in the footer) don't establish the company's own location.
function directory(url: string, $: CheerioAPI) {
  const { hostname, pathname } = new URL(url);
  const entries = new Set<string>();
  const localRows = new Set<string>();
  function record(name: string, location: string) {
    if (city.test(location)) localRows.add(companySlug(name));
  }
  if (hostname === 'inc42.com' && pathname.startsWith('/features/')) {
    $('table').each((_, table) => {
      const rows = $(table).find('tr');
      const headers = rows.first().children('td,th').map((_, el) => companySlug($(el).text())).get();
      // The minicorn table has no header. Its fourth cell lists headquarters.
      const index = pathname.includes('/india-minicorn-tracker-') ? 3 : headers.indexOf('headquarters');
      if (index < 0) return;
      rows.each((_, tr) => {
        const cells = $(tr).children('td');
        record(cells.first().text(), cells.eq(index).text());
      });
    });
  } else if (hostname === 'www.ycombinator.com' && pathname === '/companies/location/india') {
    $('li a.justify-start').each((_, a) => {
      record($(a).find('span.text-2xl').first().text(), $(a).children('span').last().text());
    });
  } else if (hostname === 'gccexplorer.com' && pathname === '/technology-gcc-companies-in-bangalore') {
    $('table tbody tr').each((_, tr) => {
      const cells = $(tr).children('td,th');
      record(cells.eq(1).text().replace(/Fortune 500\s*$/, ''), cells.eq(3).text());
    });
  }
  // A chapter or city page alone is insufficient. Require a matching named
  // entry in a known directory, with the city both in its URL and its title.
  if (city.test(pathname) && city.test($('h1').first().text())) {
    const selectors: Record<string, string> = {
      'flexiple.com': '.gcc-name',
      'www.gccscout.com': 'tbody tr th a[href^="/gcc/"]',
      'inc42.com': 'aside li .list-trending-text',
      'builtin.com': '.article-content h3, .snippet-box li',
    };
    const selector = selectors[hostname];
    if (selector) $(selector).each((_, el) => { entries.add(companySlug($(el).text())); });
  }
  return { entries, localRows };
}

async function check(url: string): Promise<Check> {
  // A PDF needs visual review. A 200 on its own would tell us nothing.
  if (/\.pdf(?:$|\?)/i.test(url)) return { state: 'PDF review' };
  const origin = new URL(url).hostname.replace(/^www\./, '');
  try {
    const page = await safeFetch(url, {
      timeoutMs: 9500,
      allowRedirect: next => next.protocol === 'https:' && next.hostname.replace(/^www\./, '') === origin,
    });
    if (page.status !== 200) return { state: 'HTTP ' + page.status };
    if (page.truncated || !/html/i.test(page.contentType)) return { state: 'incomplete' };
    const $ = load(page.body);
    $('script,style,nav,footer,noscript').remove();
    const fields = directory(url, $);
    return { state: 'read', text: companySlug($('body').text()), ...fields };
  } catch {
    return { state: 'unavailable' };
  }
}

async function auditUrls(urls: string[]) {
  const checked = new Map<string, Check>();
  if (!process.argv.includes('--check-links')) return checked;
  const byHost = new Map<string, string[]>();
  for (const url of new Set(urls)) {
    const host = new URL(url).hostname;
    byHost.set(host, [...(byHost.get(host) ?? []), url]);
  }
  const jobs = [...byHost.values()];
  async function worker() {
    while (jobs.length) {
      let paused = false;
      for (const url of jobs.shift()!) {
        const result = paused ? { state: 'deferred' } : await check(url);
        checked.set(url, result);
        if (['HTTP 403', 'HTTP 429'].includes(result.state)) paused = true;
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  return checked;
}

function write(fields: (string | undefined)[]) {
  console.log(fields.map(v => '"' + (v ?? '').replace(/"/g, '""') + '"').join(','));
}

async function main() {
  const links = BENGALURU_COMPANIES.flatMap(c => [c.evidence, c.calendar].filter((s): s is string => Boolean(s)));
  const checked = await auditUrls(links);
  const since = new Date();
  const planned = new Set<string>();
  for (let i = 0; i < 14; i++) {
    for (const query of planFlagshipQueries({ now: new Date(+since + i * 86_400_000) })) {
      const selector = query.split(' (Bengaluru OR')[0];
      for (const name of selector.replace(/[()"]/g, '').split(' OR ')) planned.add(name);
    }
  }

  const sectors = new Map(COMPANIES.map(c => [c.name, c.sector]));
  const local = new Map<string, string>();
  const listed = new Map<string, string>();
  for (const url of new Set(BENGALURU_COMPANIES.map(c => c.evidence))) {
    if (!url) continue;
    const page = checked.get(url);
    for (const name of page?.localRows ?? []) if (name) local.set(name, url);
    for (const name of page?.entries ?? []) if (name) listed.set(name, url);
  }
  write(['Name', 'Sector', 'Registry presence', 'Evidence', 'Evidence page', 'In search plan', 'Flagship calendar', 'Calendar page',
    'Directory match', 'Directory source']);
  for (const c of [...BENGALURU_COMPANIES].sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    const page = checked.get(c.evidence ?? '');
    let signal = page?.state;
    if (page?.text !== undefined) {
      const inCity = city.test(page.text);
      const corpus = '-' + page.text + '-';
      const named = [c.name, ...(c.aliases ?? [])].some(name => corpus.includes('-' + companySlug(name) + '-'));
      signal = !named ? 'name not matched' : inCity ? 'name and city on page' : 'name only';
    }
    // Directory cross-checks use the canonical name only. Product aliases
    // can refer to a different employer in another publisher's listing.
    const key = companySlug(c.name);
    const match = local.has(key) ? 'city in same entry' : listed.has(key) ? 'city directory entry' : '';
    write([c.name, sectors.get(c.name), c.presence ?? 'watchlist', c.evidence, signal,
      planned.has(c.name.length < 3 ? c.name + ' India' : c.name) ? 'yes' : 'NO',
      c.calendar, checked.get(c.calendar ?? '')?.state, match, local.get(key) ?? listed.get(key)]);
  }
}
main().catch(() => {
  console.error('Coverage audit failed');
  process.exitCode = 1;
});
