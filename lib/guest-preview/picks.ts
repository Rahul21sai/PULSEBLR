import type { PipelineStage } from 'mongoose';
import connectDB from '@/lib/mongodb';
import Event from '@/lib/models/Event';
import { buildEventFilter } from '@/lib/events/query';
import { discoveryRankExpr, discoverySort } from '@/lib/events/discovery-order';
import { PREVIEW_FIELDS, toPreviewEvents } from './events';
import { GUEST_PREVIEW_LIMIT } from '@/lib/guest-preview/limits';

type Pick = {
  event: { _id: unknown; title: string; organizer?: string; startDateTime: Date };
  clusterKey?: string;
};

// Fetch a bounded surplus in one pass so cross-posts don't occupy multiple slots.
// A Spotlight pin wins first, followed by the same ranking as the member feed.
export async function previewPicks(filter: PipelineStage.Match['$match']) {
  const candidates = await Event.aggregate<Pick>([
    { $match: filter },
    { $set: { pinned: { $eq: [{ $type: '$spotlightAt' }, 'date'] }, discoveryRank: discoveryRankExpr() } },
    { $sort: { pinned: -1, ...discoverySort } },
    { $limit: GUEST_PREVIEW_LIMIT * 3 },
    { $project: {
      _id: 0,
      clusterKey: 1,
      event: Object.fromEntries(PREVIEW_FIELDS.map(field => [field, '$' + field])),
    } },
  ]);
  // Give each host a turn before showing another date from the same series.
  // A quiet week still gets all its distinct events, in rank order within each group.
  const seen: Pick[] = [];
  const hosts = new Set<string>();
  const picks: Pick[] = [];
  const repeatHosts: Pick[] = [];
  for (const candidate of candidates) {
    const { event, clusterKey } = candidate;
    if (seen.some(pick =>
      (clusterKey && pick.clusterKey === clusterKey) ||
      (pick.event.title === event.title && +pick.event.startDateTime === +event.startDateTime)
    )) continue;
    seen.push(candidate);
    const host = event.organizer?.trim().toLowerCase();
    if (host && hosts.has(host)) {
      repeatHosts.push(candidate);
      continue;
    }
    if (host) hosts.add(host);
    picks.push(candidate);
    if (picks.length === GUEST_PREVIEW_LIMIT) break;
  }
  return toPreviewEvents(picks.concat(repeatHosts).map(pick => pick.event));
}

export async function getGuestPicks() {
  await connectDB();
  return previewPicks(buildEventFilter({ techOnly: true, includeOngoing: true }, null));
}
