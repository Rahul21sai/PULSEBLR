import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth';
import connectDB from '@/lib/mongodb';
import User, { newCalendarFeedToken, type IUserCalendarFeed } from '@/lib/models/User';
import { ensureUser } from '@/lib/user-record';
import { absoluteUrl } from '@/lib/canonical-origin';
import { calendarFeedPath, toWebcalUrl } from '@/lib/calendar/ics';
import { errorLogLine } from '@/lib/http/errors';

const privateHeaders = { 'Cache-Control': 'private, no-store' };

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: privateHeaders });
}

// The URL is built from the configured canonical origin, never from the request's Host.
function feedResponse(feed?: IUserCalendarFeed) {
  const url = feed?.token ? absoluteUrl(calendarFeedPath(feed.token)) : null;
  return NextResponse.json({ feed: {
    enabled: Boolean(feed?.enabled),
    url,
    webcalUrl: url ? toWebcalUrl(url) : null,
    createdAt: feed?.createdAt?.toISOString() ?? null,
    lastPolledAt: feed?.lastPolledAt?.toISOString() ?? null,
  } }, { headers: privateHeaders });
}

async function calendarOwner(request: NextRequest) {
  const session = await auth();
  const user = session?.user;
  if (!user?.id) return { response: jsonError('Unauthorized', 401) };
  // A tab that was open before an account switch must never reveal or edit the new owner's link.
  const expected = request.headers.get('X-PulseBLR-Owner');
  if (expected !== null && expected !== user.id) {
    return { response: jsonError('Your account changed. Reload to manage your calendar.', 412) };
  }
  return { id: user.id, email: user.email, name: user.name };
}

type Owner = { id: string; email?: string | null; name?: string | null };

async function getOrCreateFeed(owner: Owner) {
  await connectDB();
  const user = await ensureUser(owner.id, owner.email, owner.name);
  if (user.calendarFeed?.token) return user.calendarFeed;

  // Multiple tabs can open Calendar, Tracker and Settings at once. Only the first may mint the link.
  const minted = await User.findOneAndUpdate(
    { googleId: owner.id, 'calendarFeed.token': { $in: [null, ''] } },
    { $set: { calendarFeed: { token: newCalendarFeedToken(), enabled: false, createdAt: new Date() } } },
    { returnDocument: 'after' },
  ).select('calendarFeed');
  if (minted) return minted.calendarFeed;
  const winner = await User.findOne({ googleId: owner.id }).select('calendarFeed').orFail();
  return winner.calendarFeed;
}

export async function GET(request: NextRequest) {
  const owner = await calendarOwner(request);
  if (owner.response) return owner.response;
  try {
    return feedResponse(await getOrCreateFeed(owner));
  } catch (error) {
    console.error('Error reading calendar feed:', errorLogLine(error));
    return jsonError('Failed to read your calendar feed', 500);
  }
}

export async function PUT(request: NextRequest) {
  const owner = await calendarOwner(request);
  if (owner.response) return owner.response;
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body) || (!('enabled' in body) && !('rotate' in body))) {
      return jsonError('Provide a calendar link change', 400);
    }
    if ('enabled' in body && typeof body.enabled !== 'boolean') return jsonError('Invalid enabled value', 400);
    if ('rotate' in body && typeof body.rotate !== 'boolean') return jsonError('Invalid rotate value', 400);

    const feed = await getOrCreateFeed(owner);
    const changes: Record<string, string | boolean | Date> = {};
    if (typeof body.enabled === 'boolean') changes['calendarFeed.enabled'] = body.enabled;
    if (body.rotate) {
      changes['calendarFeed.token'] = newCalendarFeedToken();
      changes['calendarFeed.createdAt'] = new Date();
    }
    if (!Object.keys(changes).length) return feedResponse(feed);

    // Update only the requested fields. A concurrent pause must survive replacement and a
    // concurrent pause/resume must never write an old token back over a revocation.
    const updated = await User.findOneAndUpdate(
      { googleId: owner.id },
      { $set: changes, ...(body.rotate ? { $unset: { 'calendarFeed.lastPolledAt': 1 } } : {}) },
      { returnDocument: 'after' },
    ).select('calendarFeed').orFail();
    return feedResponse(updated.calendarFeed);
  } catch (error) {
    console.error('Error updating calendar feed:', errorLogLine(error));
    return jsonError('Failed to update your calendar feed', 500);
  }
}
