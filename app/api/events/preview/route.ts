import { NextResponse } from 'next/server';
import type { PipelineStage } from 'mongoose';
import connectDB from '@/lib/mongodb';
import Event from '@/lib/models/Event';
import { buildEventFilter, FEED_FIELDS } from '@/lib/events/query';
import { discoveryRankExpr, discoverySort } from '@/lib/events/discovery-order';
import { toFeedEvents } from '@/lib/events/serialize';
import { countGuestPreviewLoad } from '@/lib/guest-preview/metrics';
import { errorLogLine, routeFailure } from '@/lib/http/errors';

export const dynamic = 'force-dynamic';

type Pick = {
  event: { _id: unknown; title: string; startDateTime: Date };
  clusterKey?: string;
};

// Mongo's top-one sort bounds memory, and only the winning card crosses the network.
// The ranking matches the member feed within each group. A valid Spotlight pin wins first.
async function topPick(filter: PipelineStage.Match['$match']): Promise<Pick | undefined> {
  const [pick] = await Event.aggregate<Pick>([
    { $match: filter },
    { $set: { pinned: { $eq: [{ $type: '$spotlightAt' }, 'date'] }, discoveryRank: discoveryRankExpr() } },
    { $sort: { pinned: -1, ...discoverySort } },
    { $limit: 1 },
    { $project: {
      _id: 0,
      clusterKey: 1,
      event: Object.fromEntries(['_id', ...FEED_FIELDS].map(field => [field, '$' + field])),
    } },
  ]);
  return pick;
}

export async function GET() {
  try {
    await connectDB();
    // Both requests use the same time window. Guest-supplied filters and pagination
    // cannot rotate the picks or change the count.
    const filter = buildEventFilter({ techOnly: true, includeOngoing: true }, null);
    const [first, total] = await Promise.all([topPick(filter), Event.countDocuments(filter)]);
    const picks = first ? [first.event] : [];
    if (first && total > 1) {
      // The ingestion cluster is normalized title + IST day, so source copies with
      // slightly different start times cannot take both cards. Cover unclustered rows too.
      const { _id, title, startDateTime } = first.event;
      const second = await topPick({
        ...filter,
        $nor: [
          { _id }, { title, startDateTime },
          ...(first.clusterKey ? [{ clusterKey: first.clusterKey }] : []),
        ],
      });
      if (second) picks.push(second.event);
    }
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
