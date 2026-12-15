// npx tsx scripts/review-platform-events.ts
// Read-only editorial fallback when a hosted run cannot read the public directories.
// Check each lead against the live feed and organizer before adding a reviewed row.
// Never send a raw snapshot, publish an inferred event or retry a refused host here.
import { offTopicReason } from '../lib/events/off-topic';
import { scrapeDistrict } from '../lib/scrapers/adapters/district';
import { scrapeEventbrite } from '../lib/scrapers/adapters/eventbrite';
import { readReviewedEvents, reviewedEditionFor } from '../lib/scrapers/adapters/reviewed-events';
import { isNearTwin, istDayKey } from '../lib/scrapers/core/event-match';
import { isBengaluru } from '../lib/scrapers/core/geo';
import type { RawEvent } from '../lib/scrapers/core/types';

const topics = /\b(?:AI|ML|GenAI|AI\/ML|tech(?:nology)?|developer[s]?|engineering|data science|hackathon|cybersecurity|robotics|SaaS|cloud|open source|software|fintech|hardware|machine learning|blockchain|devops|semiconductors?|quantum|innovation summit)\b/i;
const ticket = {
  district: /^https:\/\/www\.district\.in\/events\/[a-z0-9-]+-buy-tickets\/?$/i,
  eventbrite: /^https:\/\/www\.eventbrite\.com\/e\/[a-z0-9-]+-\d+\/?$/i,
};

export function shortlist(rows: RawEvent[], now: Date) {
  const known = readReviewedEvents(undefined, now);
  if (known.errors.length) throw new Error('Fix the reviewed catalog before comparing new leads');
  const leads: RawEvent[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.source !== 'district' && row.source !== 'eventbrite') continue;
    if (!Number.isFinite(+row.startDateTime) || row.startDateTime < now || row.soldOut ||
        row.rawFormat === 'online' || isBengaluru(row) !== true || offTopicReason(row) ||
        !topics.test(row.title)) continue;
    const url = row.sourceUrl.split(/[?#]/)[0].replace(/\/$/, '');
    if (!ticket[row.source].test(url)) continue;
    const clean = { ...row, sourceUrl: url };
    const key = (row.source === 'eventbrite' ? url.split('-').at(-1) : url) + '@' + +row.startDateTime;
    if (seen.has(key) || reviewedEditionFor(clean) ||
        known.events.some(event => isNearTwin(event, clean)) ||
        leads.some(event => isNearTwin(event, clean))) continue;
    seen.add(key);
    leads.push(clean);
  }
  return leads.map(row => ({ day: istDayKey(row.startDateTime), title: row.title, url: row.sourceUrl }));
}

async function main() {
  const results = await Promise.all([scrapeDistrict(), scrapeEventbrite()]);
  for (const result of results) {
    console.error(result.sourceId, result.events.length, 'listings,', result.errors.length, 'errors');
    if (result.errors.length) process.exitCode = 1;
  }
  console.log(JSON.stringify(shortlist(results.flatMap(r => r.events), new Date()), null, 2));
}

if (require.main === module) main().catch(() => {
  console.error('Could not complete platform review');
  process.exitCode = 1;
});
