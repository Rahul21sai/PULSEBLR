import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Contact from '@/lib/models/Contact';
import Event from '@/lib/models/Event';
import { requireUser } from '@/lib/api-auth';
import { findOwnedFolder, folderToDTO, contactToDTO, isValidId } from '@/lib/contacts/service';
import { canViewEvent } from '@/lib/events/visibility';
import { canPatchImplicitFolder } from '@/lib/contacts/capture-context';
import { duplicateKeyFields, errorLogLine, routeFailure } from '@/lib/http/errors';
import { FOLDER_FIELDS } from '@/lib/contacts/folder-fields';

/**
 * One folder: read it with its contacts, rename it, archive it, or delete it.
 *
 * `params` is a Promise in Next 16.2.9 and must be awaited. The inline type is used rather
 * than the generated `RouteContext<'/api/folders/[id]'>` helper, because that helper indexes
 * a union in `.next/types/routes.d.ts` which only lists routes present at the last build —
 * so a brand-new route does not typecheck until typegen re-runs.
 */

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireUser();
  if ('response' in gate) return gate.response;

  try {
    await connectDB();
    const { id } = await params;
    const folder = await findOwnedFolder(gate.userId, id);
    // Same 404 for "not yours" as for "does not exist", so ownership is not observable.
    if (!folder) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const contacts = await Contact.find({ userId: gate.userId, folderId: folder._id })
      .sort({ scannedAt: -1 })
      .lean();

    return NextResponse.json({
      folder: folderToDTO(folder.toObject(), { contactCount: contacts.length }),
      contacts: contacts.map(contactToDTO),
    });
  } catch (error) {
    console.error('Error fetching folder:', errorLogLine(error));
    const failure = routeFailure(error, 'Failed to fetch folder');
    return NextResponse.json(failure.body, { status: failure.status });
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireUser();
  if ('response' in gate) return gate.response;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'A folder update must be an object.' }, { status: 400 });
    }
    await connectDB();
    const { id } = await params;
    const folder = await findOwnedFolder(gate.userId, id);
    if (!folder) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    if (folder.implicit && !canPatchImplicitFolder(body)) {
      return NextResponse.json(
        { error: 'The folder for people met outside an event cannot be renamed, archived or linked to an event.' },
        { status: 400 }
      );
    }

    // `userId` is never assignable — ownership cannot be transferred by a request body.
    if (typeof body.name === 'string' && body.name.trim()) folder.name = body.name.trim();
    if (typeof body.note === 'string') folder.note = body.note;
    if (typeof body.venue === 'string') folder.venue = body.venue;

    if (typeof body.eventDate === 'string') {
      const parsed = new Date(body.eventDate);
      if (!Number.isNaN(parsed.getTime())) folder.eventDate = parsed;
    }

    if (typeof body.eventId === 'string') {
      if (!body.eventId) {
        folder.eventId = undefined;
      } else if (isValidId(body.eventId)) {
        const event = await Event.findById(body.eventId).select(
          'startDateTime venue area visibility createdByUserId deletedAt'
        );
        /**
         * A FIFTH ID-ADDRESSABLE PATH, and it needs the same guard as the other four.
         *
         * This route copies the event's `startDateTime` and `venue` onto a folder the CALLER owns.
         * Without the check, anybody could link their own folder to a stranger's private event by id
         * and read its date and venue straight back out of their own folder — and it is a durable
         * copy, denormalised on purpose so the folder survives `pruneStale()`, which means no later
         * access-control change can claw it back. Exactly the shape of the `POST /api/tracker` leak.
         *
         * Silently ignored rather than 404'd, matching the existing behaviour for a nonexistent
         * event: this is one optional field of a PATCH that also renames and archives, so refusing
         * the whole request would fail a rename because of an unrelated bad id. The folder simply
         * stays unlinked.
         */
        if (event && canViewEvent(event, gate.userId)) {
          folder.eventId = event._id;
          if (!folder.eventDate) folder.eventDate = event.startDateTime;
          if (!folder.venue) folder.venue = event.venue || event.area || undefined;
        }
      }
    }

    if (typeof body.archived === 'boolean') {
      folder.archivedAt = body.archived ? new Date() : undefined;
    }

    // `.save()` so the slug-deriving `pre('validate')` hook runs on a rename.
    await folder.save();
    return NextResponse.json({ folder: folderToDTO(folder.toObject()) });
  } catch (error) {
    // A rename collides on `{ userId, slug }`, the only unique index a PATCH can reach. Branched on
    // it anyway, as `POST /api/folders` is: any other collision would be a schema bug, and naming the
    // folder's name for it is the exact mislabel CLAUDE.md §9 records.
    if (duplicateKeyFields(error)?.includes('slug')) {
      return NextResponse.json(
        { error: 'You already have a folder with that name' },
        { status: 409 }
      );
    }
    console.error('Error updating folder:', errorLogLine(error));
    // `name` has `maxlength: 120` and `note` 2000, and nothing above checks either, so a long rename
    // was a 500. It is a 400 naming the field now. `.save()` also validates what was already stored,
    // which the same wording describes truthfully: it is about the VALUE, not about this edit.
    const failure = routeFailure(error, 'Failed to update folder', FOLDER_FIELDS);
    return NextResponse.json(failure.body, { status: failure.status });
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const gate = await requireUser();
  if ('response' in gate) return gate.response;

  try {
    await connectDB();
    const { id } = await params;
    const folder = await findOwnedFolder(gate.userId, id);
    if (!folder) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    // Contacts are deleted with their folder. They are meaningless without it — a contact
    // records "who I met at this event" — and leaving them behind would make them
    // unreachable rather than preserved. Scoped by userId as well as folderId on principle.

    /*
     * COLLECT THE AFFECTED PERSONS BEFORE THE DELETE. The order is the whole point.
     *
     * `personIdsInFolder` reads `Contact.personId` for this folder. After the `deleteMany` those
     * rows are gone, so there is no way left to discover which Persons need recomputing — their
     * counters would silently keep counting encounters that no longer exist, and a Person whose
     * only contacts lived here would remain as a ghost row in `/people` with no history behind it.
     * There is no recovering that ordering later.
     */
    let affectedPersonIds: string[] = [];
    try {
      const { personIdsInFolder } = await import('@/lib/people/service');
      affectedPersonIds = await personIdsInFolder(gate.userId, folder._id);
    } catch (err) {
      console.error('Could not read the person ids for this folder before deleting it:', errorLogLine(err));
    }

    const removed = await Contact.deleteMany({ userId: gate.userId, folderId: folder._id });
    await folder.deleteOne();

    /*
     * Non-fatal, and after the fact: the delete the user asked for has committed. A failure here is
     * a consistency problem to log and repair with `recomputePerson`, not a reason to report that
     * their delete failed when it did not.
     */
    if (affectedPersonIds.length) {
      try {
        const { onFolderDeleted } = await import('@/lib/people/service');
        await onFolderDeleted(gate.userId, affectedPersonIds);
      } catch (err) {
        console.error('Folder deleted but the person spine was not updated:', errorLogLine(err));
      }
    }

    return NextResponse.json({ message: 'Deleted', contactsDeleted: removed.deletedCount ?? 0 });
  } catch (error) {
    console.error('Error deleting folder:', errorLogLine(error));
    const failure = routeFailure(error, 'Failed to delete folder');
    return NextResponse.json(failure.body, { status: failure.status });
  }
}
