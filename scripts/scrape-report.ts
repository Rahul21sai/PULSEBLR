import type { PipelineOptions, PipelineResult } from '../lib/scrapers/pipeline';
import { COMMUNITY_CALENDARS } from '../lib/scrapers/community-calendars';
import { cleanSearchUrl } from '../lib/scrapers/flagship-search';
import { toLogLine } from '../lib/security/control-chars';

// A report is public in Actions. Keep page text, response bodies, query strings,
// arbitrary error messages and credential values out of the Markdown.
export function scrapeReport(result: PipelineResult, options: PipelineOptions) {
  const { sources, tagging, ingestion, flagship, dryRun } = result;
  const warnings: string[] = [];
  const failures: string[] = [];
  const issues = sources.filter(s => s.errors > 0);
  if (ingestion.errors) failures.push(ingestion.errors + ' database ingestion errors.');
  if (result.sourceStorageErrors) failures.push('Failed source database operations — ' + result.sourceStorageErrors + '.');
  if (!options.onlySources?.length && result.totalNormalized && !result.liveRows) {
    failures.push('Only the checked-in review file produced events. No live listings survived.');
  }
  if (result.pruneFailed) failures.push('Pruning failed. Check database access.');
  if (!options.onlySources?.length && !result.totalNormalized) failures.push('No usable events in the full run.');
  if (options.onlySources?.length && !result.totalNormalized &&
      (!sources.length || sources.every(s => s.errors))) {
    failures.push('The selected sources returned no events and none completed cleanly.');
  }
  if (issues.length) warnings.push(issues.length + ' sources reported errors. See the source table.');
  if (result.errors.length && !issues.length) warnings.push(result.errors.length + ' pipeline warnings. Check the job log.');
  if (tagging.gatewayFallback) warnings.push('Claude gateway used a same-tier replacement. Update CLAUDE_GATEWAY_MODEL.');
  const providers = Object.entries(tagging.providers);
  if (providers.length && tagging.total && !tagging.llm) {
    warnings.push('Configured models classified zero events. Every event used keywords.');
  } else if (Object.keys(tagging.errors).length) warnings.push('A tagging provider failed at least one batch.');
  if (flagship && flagship.planned && flagship.failed === flagship.attempted) {
    warnings.push(flagship.news?.completed
      ? 'Primary search unavailable. Backup news feeds supplied narrower coverage.'
      : 'No public web searches completed. Organizer calendars run independently.');
  }
  const published = result.publishedReviewIds?.filter(id => /^[0-9a-f]{24}$/i.test(id));
  if (published?.length) warnings.push(published.length + ' published events have unavailable links. Check for sold-out or cancelled editions.');
  const status = failures.length ? 'Failed' : warnings.length ? 'Partial coverage' : 'Completed';
  const lines = [
    '## ' + (dryRun ? 'Public scraper dry run' : 'Event scraper') + ' — ' + status,
    ...failures.map(message => '**' + message + '**'), ...warnings,
    `${result.totalScraped} scraped · ${result.totalNormalized} unique after checks · ${result.backoff.skipped} deferred`,
    dryRun ? 'Using public seeds and current discoveries. MongoDB, pruning and model calls are disabled.'
      : `${ingestion.inserted} inserted · ${ingestion.updated} updated · ${ingestion.crossSourceMerged} merged · ` +
        `${ingestion.duplicates} duplicates · ${ingestion.errors} write errors · ` +
        (result.pruneFailed ? 'pruning failed' : result.pruneAttempted ? result.pruned + ' pruned' : 'pruning skipped'),
    ...(result.unavailableEditions ? [result.unavailableEditions +
      ' unavailable edition pages excluded. Existing published listings may require review.'] : []),
    '### Tagging',
    `${tagging.llm}/${tagging.total} classified by models · ${tagging.keywords} by keywords`,
    ...providers.map(([name, count]) => name + ' — ' + count + ' classified' +
      (tagging.errors[name] ? ', last failure ' + tagging.errors[name] : '') +
      (tagging.disabled.includes(name) ? ', paused' : '')),
  ];
  if (!providers.length && !dryRun) lines.push(options.skipLlm ? 'Keyword-only run requested.' : 'No active model provider.');
  const chapters = new Set(COMMUNITY_CALENDARS.map(row => row.url));
  if (result.lumaCompanions?.length) {
    lines.push('### Companion calendars on Luma',
      'Separate from primary directories. Event counts are included in Luma host totals before deduplication.',
      result.lumaCompanions.map(row => '- ' + row.label + ' — ' + row.status + ' · ' + row.events + ' events').join('\n'));
  }
  const direct = sources.filter(row => chapters.has(row.sourceId));
  if (direct.length) lines.push('### Developer communities',
    direct.length + ' calendars checked · ' + direct.reduce((n, row) => n + row.events, 0) + ' editions before deduplication');
  if (flagship) {
    const r = flagship;
    lines.push('### Bengaluru company and venue discovery',
      (r.provider === 'brave' ? 'Brave' : 'GDELT (no Brave key)') + ' — ' +
      `${r.attempted - r.failed}/${r.planned} searches completed · ${r.failed} failed · ` +
      `${r.planned - r.attempted} unattempted · ${r.retries ?? 0} retries`,
      `${r.calendars - r.failedCalendars}/${r.calendars} calendars read · ${r.editions - r.failedEditions}/${r.editions} edition pages read`);
    if (r.searchErrors?.length) lines.push(r.searchErrors.join(', '));
    if (r.news) lines.push('Bing News RSS backup — ' + r.news.completed + '/' + r.news.planned +
      ' feeds read · ' + r.news.leads + ' additional leads' + (r.news.failure ? ' · ' + r.news.failure : ''));
    if (r.alternateCalendars?.length) lines.push('Alternate organizer calendars — ' + r.alternateCalendars.join(', '));
    if (r.directories) lines.push('Backup organizer directories — ' + r.directories.completed + '/' +
      r.directories.planned + ' read · ' + r.directories.leads + ' additional leads');
    if (r.unavailable.length) lines.push('Unavailable calendars — ' + r.unavailable.join(', '));
  }
  if (published?.length) lines.push('### Check published events in Admin',
    published.map(id => '- `/admin?tab=events&eventId=' + id + '`').join('\n'));
  const reviews = new Set<string>();
  for (const item of [...sources.flatMap(row => row.review ?? []), ...(flagship?.review ?? [])]) {
    const url = cleanSearchUrl(item.split(' — ').at(-1) ?? '');
    if (url && /^https:\/\/[a-z0-9./_~%+-]+$/i.test(url)) reviews.add(url);
  }
  lines.push('### Source counts before deduplication',
    ['| Source | Events | Errors | First HTTP error |', '|---|---:|---:|---|',
      ...sources.map(row => {
        const label = toLogLine(row.label, 100).replace(/[^\p{L}\p{N} .,&/()—-]/gu, ' ');
        const status = row.firstError?.match(/\bHTTP [45]\d\d\b/)?.[0] ?? '—';
        return `| ${label} | ${row.events} | ${row.errors} | ${status} |`;
      })].join('\n'));
  if (reviews.size) lines.push('### Unverified public links for review (' + reviews.size + ')',
    ['```text', ...[...reviews].sort(), '```'].join('\n'));
  return { markdown: lines.join('\n\n') + '\n', warnings, failures };
}
