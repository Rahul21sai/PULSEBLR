import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import connectDB from '@/lib/mongodb';
import Folder from '@/lib/models/Folder';
import Event from '@/lib/models/Event';
import { ensureFolderForEvent } from '@/lib/contacts/service';
import { isObjectIdLike } from '@/lib/person-types';
import { canViewEvent } from '@/lib/events/visibility';

const headers = { 'Cache-Control': 'private, no-store' };
function reply(body: unknown, status = 200) { return NextResponse.json(body, { status, headers }); }
async function existingFolder(userId: string, eventId: string) {
  return Folder.findOne({ userId, eventId, implicit: { $ne: true } }).select('eventId archivedAt');
}
function folderReply(folder: { _id: unknown; eventId?: unknown; archivedAt?: unknown }, created = false) {
  if (folder.archivedAt) return reply({ error: 'Restore this event folder before capturing here.' }, 409);
  return reply({ folder: { _id: String(folder._id), eventId: String(folder.eventId) }, created }, created ? 201 : 200);
}
async function visibleEvent(eventId: string, userId: string) {
  const event = await Event.findById(eventId).select('title startDateTime venue area visibility createdByUserId deletedAt');
  return event && canViewEvent(event, userId) ? event : null;
}

export async function GET(request: NextRequest) {
  const gate = await requireUser();
  if ('response' in gate) return gate.response;
  const eventId = request.nextUrl.searchParams.get('eventId');
  if (!isObjectIdLike(eventId)) return reply({ error: 'Choose a valid event.' }, 400);
  try {
    await connectDB();
    const folder = await existingFolder(gate.userId, eventId);
    if (folder) return folderReply(folder);
    if (!await visibleEvent(eventId, gate.userId)) return reply({ error: 'Event not found.' }, 404);
    return reply({ folder: null });
  } catch (error) {
    console.error('Could not resolve capture context:', error);
    return reply({ error: 'Could not prepare this event.' }, 500);
  }
}

export async function POST(request: NextRequest) {
  const gate = await requireUser();
  if ('response' in gate) return gate.response;
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
    !isObjectIdLike((body as Record<string, unknown>).eventId) || (body as Record<string, unknown>).confirm !== true) {
    return reply({ error: 'Confirm a valid event before preparing its folder.' }, 400);
  }
  const eventId = (body as { eventId: string }).eventId;
  try {
    await connectDB();
    const existing = await existingFolder(gate.userId, eventId);
    if (existing) return folderReply(existing);
    const event = await visibleEvent(eventId, gate.userId);
    if (!event) return reply({ error: 'Event not found.' }, 404);
    const result = await ensureFolderForEvent(gate.userId, event, { adoptUnlinked: false });
    if (String(result.folder.eventId) !== eventId) return reply({ error: 'Could not prepare this event.' }, 409);
    return folderReply(result.folder, result.outcome === 'created');
  } catch (error) {
    console.error('Could not prepare capture folder:', error);
    return reply({ error: 'Could not prepare this event.' }, 500);
  }
}
