import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User, { newCardToken } from '@/lib/models/User';
import Folder from '@/lib/models/Folder';
import { requireUser } from '@/lib/api-auth';
import { ensureUser } from '@/lib/user-record';
import { auth } from '@/auth';
import { CARD_CONTEXT_TOKEN_PATTERN, parseCardInput } from '@/lib/cards/input';
import { ensureOwnerCardIdentity, ownerCardDTO } from '@/lib/cards/service';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  const gate = await requireUser();
  if ('response' in gate) return gate.response;
  try {
    await connectDB();
    const session = await auth();
    const user = await ensureOwnerCardIdentity(await ensureUser(gate.userId, session?.user?.email, session?.user?.name));
    return NextResponse.json({ card: await ownerCardDTO(user, gate.userId) }, { headers: NO_STORE });
  } catch (error) {
    console.error('Error reading card:', error);
    return NextResponse.json({ error: 'Failed to read your card' }, { status: 500, headers: NO_STORE });
  }
}

export async function PUT(request: NextRequest) {
  const gate = await requireUser();
  if ('response' in gate) return gate.response;
  const body = await request.json().catch(() => null);
  const parsed = parseCardInput(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400, headers: NO_STORE });

  try {
    await connectDB();
    const input = parsed.value;
    const presentationFolder = input.presentation
      ? await Folder.findOne({ _id: input.presentation.folderId, userId: gate.userId, implicit: { $ne: true } }) : null;
    if (input.presentation && !presentationFolder) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE });
    if (presentationFolder?.archivedAt && (input.presentation?.enabled === true || (input.presentation?.enabled !== false && presentationFolder.cardPresentation?.enabled))) {
      return NextResponse.json({ error: 'Archived events cannot publish a card presentation' }, { status: 400, headers: NO_STORE });
    }
    const nextPresentation = input.presentation && presentationFolder ? {
      publicToken: presentationFolder.cardPresentation?.publicToken,
      enabled: presentationFolder.cardPresentation?.enabled ?? false,
      headline: presentationFolder.cardPresentation?.headline,
      photoUrl: presentationFolder.cardPresentation?.photoUrl,
      eventLabel: presentationFolder.cardPresentation?.eventLabel,
      ...Object.fromEntries(Object.entries(input.presentation).filter(([key]) => key !== 'folderId')),
    } : null;
    const activeFolder = input.activeFolderId
      ? input.activeFolderId === presentationFolder?._id.toString() ? presentationFolder
        : await Folder.findOne({ _id: input.activeFolderId, userId: gate.userId, implicit: { $ne: true } })
      : null;
    if (input.activeFolderId && !activeFolder) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE });
    if (activeFolder) {
      const activePresentation = activeFolder === presentationFolder ? nextPresentation : activeFolder.cardPresentation;
      if (activeFolder.archivedAt || activePresentation?.enabled !== true) {
        return NextResponse.json({ error: 'Publish an active event presentation before selecting it' }, { status: 400, headers: NO_STORE });
      }
    }
    const session = await auth();
    const user = await ensureOwnerCardIdentity(await ensureUser(gate.userId, session?.user?.email, session?.user?.name));
    const changes: Record<string, unknown> = {};
    for (const key of ['displayName', 'headline', 'company', 'role', 'linkedin', 'instagram', 'x', 'github', 'website', 'email', 'phone', 'photoUrl'] as const) {
      if (input[key] !== undefined) changes[`card.${key}`] = input[key];
    }
    if (input.links !== undefined) changes['card.links'] = input.links;
    if (input.enabled !== undefined) changes['card.enabled'] = input.enabled;
    if (input.revealPhone !== undefined) changes['card.revealPhone'] = input.revealPhone;
    if (input.rotate) changes['card.token'] = newCardToken();
    if (input.activeFolderId !== undefined) changes['card.activeFolderId'] = input.activeFolderId;
    if (presentationFolder && nextPresentation) {
      const scope = { _id: presentationFolder._id, userId: gate.userId, implicit: { $ne: true } };
      if (!presentationFolder.cardPresentation) {
        await Folder.updateOne({ ...scope, $or: [{ cardPresentation: { $exists: false } }, { cardPresentation: null }] }, { $set: { cardPresentation: { enabled: false } } });
      }
      if (input.presentation?.enabled === true) {
        await Folder.updateOne({ ...scope, archivedAt: null, 'cardPresentation.publicToken': { $not: CARD_CONTEXT_TOKEN_PATTERN } }, {
          $set: { 'cardPresentation.publicToken': newCardToken() },
        }, { runValidators: true });
      }
      const presentationChanges: Record<string, unknown> = {};
      for (const key of ['enabled', 'headline', 'photoUrl', 'eventLabel'] as const) {
        if (input.presentation?.[key] !== undefined) presentationChanges[`cardPresentation.${key}`] = input.presentation[key];
      }
      if (Object.keys(presentationChanges).length) {
        const updated = await Folder.updateOne({ ...scope, ...(input.presentation?.enabled === true ? { archivedAt: null } : {}) }, { $set: presentationChanges }, { runValidators: true });
        if (!updated.matchedCount) return NextResponse.json({ error: 'That event is unavailable' }, { status: 400, headers: NO_STORE });
      }
      if (input.presentation?.enabled === false && input.activeFolderId === undefined) {
        await User.updateOne({ _id: user._id, 'card.activeFolderId': presentationFolder._id }, { $set: { 'card.activeFolderId': null } });
      }
    }
    if (Object.keys(changes).length) await User.updateOne({ _id: user._id }, { $set: changes }, { runValidators: true });
    const saved = await User.findById(user._id);
    if (!saved) throw new Error('Card owner unavailable');
    return NextResponse.json({ card: await ownerCardDTO(saved, gate.userId) }, { headers: NO_STORE });
  } catch (error) {
    console.error('Error updating card:', error);
    return NextResponse.json({ error: 'Failed to update your card' }, { status: 500, headers: NO_STORE });
  }
}
