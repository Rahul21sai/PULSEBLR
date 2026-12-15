import { createHash } from 'node:crypto';
import type { Types } from 'mongoose';
import connectDB from '../mongodb';
import CardExchange from '../models/CardExchange';
import Folder, { type IFolder } from '../models/Folder';
import User from '../models/User';
import { ensureFolderForEvent, ensureGeneralFolder, upsertContact } from '../contacts/service';
import { ensureSourceProfileIndex } from '../people/service';
import { closed, publicEvent, publishedCard, tokenHash, unavailable } from './exchange';
import { isCardContextToken } from './input';
import { projectPublicCard } from './public-card';
import type { GuestCardInput } from './guest-input';

type Target = { kind: 'exchange' | 'card'; token: string; eventToken?: string };
const fingerprint = (...parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

async function saveGuest(owner: string, folder: IFolder, input: GuestCardInput, clientId: string) {
  // Never accept an owner id, profile id, folder, capture source or notes from the visitor.
  const { name, email, phone, role, company, linkedin, linkedinSlug } = input;
  const { contact } = await upsertContact(owner, folder._id as Types.ObjectId, {
    clientId, capturedVia: 'card-page', name, email, phone, role, company, linkedin, linkedinSlug,
  }, folder);
  if (!contact.personId) throw new Error('Could not link guest contact');
  return contact.personId;
}

async function acceptInvitation(digest: string, input: GuestCardInput) {
  const invite = await CardExchange.findOne({ tokenHash: digest });
  if (!invite) throw unavailable();
  if (invite.acceptedBy || invite.expiresAt <= new Date()) throw closed();
  const issuer = await publishedCard(invite.issuerId, true);
  if (!issuer || issuer.cardHash !== invite.issuerCardHash) throw unavailable();

  // Only an exact retry may recover the response. The original URL alone can no longer
  // download the card. A later edit cannot disclose newly published fields to a replay.
  const receipt = fingerprint(digest, input.requestId, input.name, input.email, input.phone,
    input.company, input.role, input.linkedin, issuer.card);
  if (invite.guestReceipt) {
    if (invite.guestReceipt !== receipt) throw closed();
    return issuer.card;
  }
  const claim = await CardExchange.updateOne(
    { _id: invite._id, acceptedBy: null, guestReceipt: null, expiresAt: { $gt: new Date() } },
    { $set: { guestReceipt: receipt } },
  );
  if (!claim.modifiedCount) throw closed();
  const event = await publicEvent(invite.eventId);
  const folder = event
    ? (await ensureFolderForEvent(invite.issuerId, event, { adoptUnlinked: false })).folder
    : await ensureGeneralFolder(invite.issuerId);
  const personId = await saveGuest(invite.issuerId, folder, input, 'exchange-' + invite._id);
  await CardExchange.updateOne({ _id: invite._id, guestReceipt: receipt }, { $set: { issuerPersonId: personId } });
  return issuer.card;
}

async function replyToCard({ token, eventToken }: Target, input: GuestCardInput) {
  // A published URL is read-only until the owner opts in. Lock both gates so disabling
  // replies, rotating the URL or archiving a presentation races safely with a save.
  const owner = await User.findOneAndUpdate({
    'card.token': token, 'card.enabled': true, 'card.allowGuestReplies': true,
  }, { $currentDate: { updatedAt: true } }, { returnDocument: 'after', timestamps: false }).select('name googleId card');
  if (!owner) throw unavailable();
  const presentation = eventToken === undefined ? null : await Folder.findOneAndUpdate({
    userId: owner.googleId, archivedAt: null, implicit: { $ne: true },
    'cardPresentation.publicToken': eventToken, 'cardPresentation.enabled': true,
  }, { $currentDate: { updatedAt: true } }, { returnDocument: 'after', timestamps: false });
  const card = projectPublicCard(owner, presentation, eventToken);
  if (!card) throw unavailable();
  const folder = presentation ?? await ensureGeneralFolder(owner.googleId);
  const clientId = 'guest-' + fingerprint(token, eventToken, input.requestId);
  await saveGuest(owner.googleId, folder, input, clientId);
  return card;
}

export async function submitGuestCard(target: Target, input: GuestCardInput) {
  const digest = target.kind === 'exchange' ? tokenHash(target.token) : undefined;
  if (target.kind === 'card' && !/^[a-zA-Z0-9_-]{16,128}$/.test(target.token)) throw unavailable();
  if (target.eventToken !== undefined && (target.kind !== 'card' || !isCardContextToken(target.eventToken))) throw unavailable();
  const db = await connectDB();
  await ensureSourceProfileIndex();
  return db.connection.transaction(async () => {
    const card = digest ? await acceptInvitation(digest, input) : await replyToCard(target, input);
    return { accepted: true as const, card };
  });
}
