import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import TrackerEntry from '@/lib/models/TrackerEntry';
import Event from '@/lib/models/Event';
import mongoose from 'mongoose';
import { getCurrentUserId } from '@/lib/auth-helpers';
import {
  validateTrackerInput,
  trackerValidationError,
  isSchemaRejection,
} from '@/lib/tracker/validate';
import { ensureFolderForEvent, FOLDER_ON_TRACKER_STATUS } from '@/lib/contacts/service';
import { canViewEvent } from '@/lib/events/visibility';
import { TRACKER_EVENT_SELECT, shapeTrackerEntry } from '@/lib/tracker/entry-view';

/**
 * GET /api/tracker/[id]
 *
 * The event goes out through `shapeTrackerEntry`, like the list: nine fields, visibility re-decided,
 * `createdByUserId` never sent. `eventId` is null when the event is no longer listed. No `lastKnown`
 * here — that folder lookup is the board's, in `GET /api/tracker`, and nothing reads this route's
 * event.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = await getCurrentUserId();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    await connectDB();
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });
    }
    const entry = await TrackerEntry.findOne({ _id: id, userId }).lean();
    if (!entry) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const event = await Event.findById(entry.eventId).select(TRACKER_EVENT_SELECT).lean();
    return NextResponse.json(shapeTrackerEntry(entry, event, userId));
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Failed to fetch tracker entry' }, { status: 500 });
  }
}

/**
 * PUT /api/tracker/[id]
 *
 * Had the same defect as POST, by a different route: `{ $set: body }` with
 * `runValidators: true` means a bad `status` is rejected by Mongoose's update validators, and
 * the catch-all reported that as 500 with `details: error.message`. This is the endpoint a
 * kanban drag calls, so the enum was reachable from a drag with a stale column id.
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = await getCurrentUserId();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'request body must be valid JSON' }, { status: 400 });
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: 'request body must be a JSON object' }, { status: 400 });
  }

  const update = body as Record<string, unknown>;
  delete update.eventId;
  delete update.userId; // cannot change ownership
  delete update.bookmarked; // A stale note or status edit cannot change the bookmark.

  // No requireEventId: a PUT sends only the fields being changed, and eventId is stripped above.
  const issues = validateTrackerInput(update);
  if (issues.length > 0) {
    return NextResponse.json(trackerValidationError(issues), { status: 400 });
  }

  try {
    await connectDB();

    const entry = await TrackerEntry.findOneAndUpdate(
      { _id: id, userId },
      { $set: update },
      { returnDocument: 'after', runValidators: true }
    ).lean();

    if (!entry) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    /*
     * RE-DECIDED ON EVERY WRITE, not trusted from tracking time.
     *
     * `POST /api/tracker` refuses to track an event the caller cannot see, but that is one check,
     * made once. An admin can soft-delete the event afterwards, or a submission can revert to its
     * author's `private` — and moving this entry to Confirmed would then copy that event's title,
     * date and venue into a folder the caller owns, a durable copy no later access change can claw
     * back (CLAUDE.md §12). An event the caller may no longer see is treated exactly like a deleted
     * one: no folder, and `eventId: null` in the response. The select carries the three guard fields
     * `canViewEvent` reads; without them it fails OPEN.
     */
    const event = await Event.findById(entry.eventId).select(TRACKER_EVENT_SELECT).lean();
    const visibleEvent = event && canViewEvent(event, userId) ? event : null;

    /*
     * Confirming an event gets you a folder to scan people into.
     *
     * Before this, folders were manual only — you confirmed an event here, then created the
     * folder by hand at the door. It also does something no other path did: it SETS
     * `Folder.eventId`. Every folder in the product had that null, which made the
     * `folder.eventId ?? folder._id` branch in `detectRepeatConnections()` unreachable and
     * counted two folders for one event as two events.
     *
     * `Attended` as well as `Confirmed`, because jumping straight there is a real path — you
     * went, and now you want to record who you met. `ensureFolderForEvent` is idempotent, so
     * moving Confirmed -> Attended -> Confirmed makes exactly one folder.
     *
     * NON-FATAL BY DESIGN. The status change is what the user asked for and it has already
     * committed; the folder is a convenience on top. So a failure here is logged rather than
     * turned into a 500 that makes a successful move look broken.
     */
    let folder: { _id: string; name: string; outcome: string } | undefined;
    const nextStatus = typeof update.status === 'string' ? update.status : undefined;
    if (
      nextStatus &&
      (FOLDER_ON_TRACKER_STATUS as readonly string[]).includes(nextStatus) &&
      visibleEvent
    ) {
      try {
        const result = await ensureFolderForEvent(userId, visibleEvent);
        folder = {
          _id: String(result.folder._id),
          name: result.folder.name,
          outcome: result.outcome,
        };
      } catch (folderError) {
        console.error('Tracker status changed but folder creation failed:', folderError);
      }
    }

    // `folder` is present only when one was ensured, so the client can link straight to it.
    const shaped = shapeTrackerEntry(entry, event, userId);
    return NextResponse.json(folder ? { ...shaped, folder } : shaped);
  } catch (error) {
    console.error('Error updating tracker entry:', error);
    // Unreachable while the validator and the schema agree; a 400 rather than a 500 if they
    // ever drift, with the real wording left in the server log instead of the response.
    if (isSchemaRejection(error)) {
      return NextResponse.json({ error: 'Invalid tracker entry' }, { status: 400 });
    }
    return NextResponse.json({ error: 'Failed to update tracker entry' }, { status: 500 });
  }
}

// DELETE /api/tracker/[id]
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = await getCurrentUserId();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    await connectDB();
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });
    }
    const entry = await TrackerEntry.findOneAndDelete({ _id: id, userId });
    if (!entry) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json({ message: 'Deleted' });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Failed to delete tracker entry' }, { status: 500 });
  }
}
