import { NextResponse } from 'next/server';
import type { PipelineStage } from 'mongoose';
import connectDB from '@/lib/mongodb';
import Event from '@/lib/models/Event';
import { buildEventFilter, FEED_FIELDS } from '@/lib/events/query';
import { discoveryRankExpr, discoverySort } from '@/lib/events/discovery-order';
import { toFeedEvents } from '@/lib/events/serialize';
import { GUEST_PREVIEW_LIMIT } from '@/lib/guest-preview/limits';
import { countGuestPreviewLoad } from '@/lib/guest-preview/metrics';
import { errorLogLine, routeFailure } from '@/lib/http/errors';

export const dynamic = 'force-dynamic';

type Pick = {
  event: { _id: unknown; title: string; startDateTime: Date };
  clusterKey?: string;
};

// Fetch a bounded surplus in one pass so cross-posts don't occupy multiple slots.
// A Spotlight pin wins first, followed by the same ranking as the member feed.
async function previewPicks(filter: PipelineStage.Match['$match']) {
  const candidates = await Event.aggregate<Pick>([
    { $match: filter },
    { $set: { pinned: { $eq: [{ $type: '$spotlightAt' }, 'date'] }, discoveryRank: discoveryRankExpr() } },
    { $sort: { pinned: -1, ...discoverySort } },
    { $limit: GUEST_PREVIEW_LIMIT * 3 },
    { $project: {
      _id: 0,
      clusterKey: 1,
      event: Object.fromEntries(['_id', ...FEED_FIELDS].map(field => [field, '$' + field])),
    } },
  ]);
  const picks: Pick[] = [];
  for (const candidate of candidates) {
    const { event, clusterKey } = candidate;
    if (picks.some(pick =>
      (clusterKey && pick.clusterKey === clusterKey) ||
      (pick.event.title === event.title && +pick.event.startDateTime === +event.startDateTime)
    )) continue;
    picks.push(candidate);
    if (picks.length === GUEST_PREVIEW_LIMIT) break;
  }
  return picks.map(pick => pick.event);
}

export async function GET() {
  try {
    await connectDB();
    // Both requests use the same time window. Guest-supplied filters and pagination
    // cannot rotate the picks or change the count.
    const filter = buildEventFilter({ techOnly: true, includeOngoing: true }, null);
    const [picks, total] = await Promise.all([previewPicks(filter), Event.countDocuments(filter)]);
    await countGuestPreviewLoad();
    return NextResponse.json(
      { events: toFeedEvents(picks), total },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('Event preview error:', errorLogLine(error));
    const failure = routeFailure(error, 'Failed to load featured events');
    return NextResponse.json(failure.body, { status: failure.status });
  }
}
