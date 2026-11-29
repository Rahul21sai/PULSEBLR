import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import connectDB from '@/lib/mongodb';
import DigestLog, { type DigestLogStatus } from '@/lib/models/DigestLog';
import { DIGEST_KIND, istDayStart } from '@/lib/notifications/digest-schedule';
import { readWorkflowRun, scheduledJobs, type JobKey, type Operations } from '@/lib/admin/operations';

async function latestRun(key: JobKey) {
  const file = scheduledJobs[key].file;
  try {
    // Only public workflow metadata is cached. The admin response and mail counts stay private.
    const response = await fetch(`https://api.github.com/repos/Rahul21sai/PULSEBLR/actions/workflows/${file}/runs?event=schedule&per_page=1`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'PulseBLR-admin' },
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(9000),
    });
    if (response.ok) return readWorkflowRun(key, await response.json());
  } catch {
    // The other job and the mail counts remain useful during a timeout.
  }
  return readWorkflowRun(key, null);
}

async function digestOutcomes(now: Date): Promise<Operations['digestToday']> {
  try {
    await connectDB();
    const rows = await DigestLog.aggregate<{ _id: DigestLogStatus; count: number }>([
      { $match: { kind: DIGEST_KIND, sentAt: { $gte: istDayStart(now), $lte: now } } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]).option({ maxTimeMS: 3500 });
    const counts = { accepted: 0, failed: 0, pending: 0 };
    for (const row of rows) {
      if (row._id === 'sent') counts.accepted = row.count;
      if (row._id === 'failed' || row._id === 'pending') counts[row._id] = row.count;
    }
    return counts;
  } catch {
    return null;
  }
}

export async function GET() {
  const gate = await requireAdmin();
  if ('response' in gate) return gate.response;
  const now = new Date();
  const [scrape, digest, digestToday] = await Promise.all([latestRun('scrape'), latestRun('digest'), digestOutcomes(now)]);
  const operations: Operations = { jobs: { scrape, digest }, digestToday, asOf: now.toISOString() };
  return NextResponse.json(operations, { headers: { 'Cache-Control': 'private, no-store' } });
}
