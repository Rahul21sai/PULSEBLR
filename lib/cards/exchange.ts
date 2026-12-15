import { createHash, randomBytes } from 'node:crypto';
import type { Types } from 'mongoose';
import { absoluteUrl } from '../canonical-origin';
import { ensureFolderForEvent, ensureGeneralFolder, upsertContact } from '../contacts/service';
import type { PublicCardDTO } from '../contacts/types';
import { canViewEvent } from '../events/visibility';
import connectDB from '../mongodb';
import CardExchange, { type ICardExchange } from '../models/CardExchange';
import Event from '../models/Event';
import User, { type IUser } from '../models/User';
import { ensureSourceProfileIndex } from '../people/service';
import { isExchangeToken } from './exchange-token';
import { ensureOwnerCardIdentity } from './service';
import { isCardProfileId } from './profile-id';
import { projectPublicCard } from './public-card';
import { publicCardToContactFields } from './to-contact';

const DAY = 24 * 60 * 60 * 1000;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');

export class ExchangeError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

export function unavailable() {
  return new ExchangeError(404, 'UNAVAILABLE', 'This exchange link is unavailable.');
}
export function closed() {
  return new ExchangeError(410, 'CLOSED', 'This exchange link has been used or has expired.');
}
function requireCard() {
  return new ExchangeError(409, 'CARD_REQUIRED', 'Enable your public card to exchange details.');
}

export function tokenHash(token: string) {
  if (!isExchangeToken(token)) throw unavailable();
  return hash(token);
}

export async function publishedCard(userId: string, lock = false) {
  const filter = { googleId: userId, 'card.enabled': true };
  // An accept serializes with card rotation, disabling sharing and deletion on either account.
  let user: IUser | null = lock
    ? await User.findOneAndUpdate(filter, { $currentDate: { updatedAt: true } }, { returnDocument: 'after', timestamps: false }).select('name googleId card')
    : await User.findOne(filter).select('name googleId card');
  if (!user?.card?.token) return null;
  if (!isCardProfileId(user.card.profileId)) user = await ensureOwnerCardIdentity(user);
  const card = projectPublicCard(user);
  return card && user.card?.token ? { card, cardHash: hash(user.card.token) } : null;
}

export async function publicEvent(eventId?: string | Types.ObjectId) {
  if (!eventId) return null;
  const event = await Event.findById(eventId).select('title startDateTime venue area visibility createdByUserId deletedAt').lean();
  if (!event || !canViewEvent(event, null)) {
    throw new ExchangeError(400, 'EVENT_UNAVAILABLE', 'Choose a public event or exchange without an event.');
  }
  return event;
}

export async function createExchange(issuerId: string, eventId?: string) {
  await connectDB();
  const issuer = await publishedCard(issuerId);
  if (!issuer) throw requireCard();
  const event = await publicEvent(eventId);
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + DAY);
  const url = absoluteUrl('/exchange/' + token);
  await CardExchange.create({ issuerId, issuerCardHash: issuer.cardHash, tokenHash: hash(token), eventId: event?._id, expiresAt });
  return { token, url, expiresAt };
}

export function exchangeState(invite: Pick<ICardExchange, 'issuerId' | 'acceptedBy' | 'guestReceipt' | 'expiresAt'>, viewer: string | null, now: Date) {
  if (invite.expiresAt <= now) throw closed();
  if (invite.guestReceipt) {
    if (viewer === invite.issuerId) return 'accepted' as const;
    throw closed();
  }
  if (invite.acceptedBy) {
    if (viewer === invite.issuerId || viewer === invite.acceptedBy) return 'accepted' as const;
    throw closed();
  }
  return viewer === invite.issuerId ? 'own' as const : 'open' as const;
}

export async function previewExchange(token: string, viewer: string | null) {
  const digest = tokenHash(token);
  await connectDB();
  const invite = await CardExchange.findOne({ tokenHash: digest }).lean();
  if (!invite) throw unavailable();
  const state = exchangeState(invite, viewer, new Date());
  if (state === 'accepted') {
    const person = viewer === invite.issuerId ? invite.issuerPersonId : invite.recipientPersonId;
    return { state, guest: !!invite.guestReceipt, personId: person?.toString(), card: null, event: null, expiresAt: invite.expiresAt };
  }
  const issuer = await publishedCard(invite.issuerId);
  if (!issuer || issuer.cardHash !== invite.issuerCardHash) throw unavailable();
  const event = await publicEvent(invite.eventId);
  return { state, card: issuer.card, event: event ? { id: String(event._id), title: event.title } : null, expiresAt: invite.expiresAt };
}

async function capture(owner: string, otherCard: PublicCardDTO, event: Awaited<ReturnType<typeof publicEvent>>, clientId: string) {
  const folder = event ? (await ensureFolderForEvent(owner, event, { adoptUnlinked: false })).folder : await ensureGeneralFolder(owner);
  const { contact } = await upsertContact(owner, folder._id as Types.ObjectId, {
    clientId, capturedVia: 'card-page', ...publicCardToContactFields(otherCard),
  }, folder);
  if (!contact.personId) throw new Error('Could not link the exchanged card to People');
  return contact.personId;
}

export async function acceptExchange(token: string, recipientId: string) {
  const digest = tokenHash(token);
  const db = await connectDB();
  // DDL runs before the transaction. The normal source-profile resolver also uses this cached promise.
  await ensureSourceProfileIndex();
  return db.connection.transaction(async () => {
    const invite = await CardExchange.findOne({ tokenHash: digest });
    if (!invite) throw unavailable();
    const state = exchangeState(invite, recipientId, new Date());
    if (invite.issuerId === recipientId) throw new ExchangeError(409, 'SELF_EXCHANGE', 'Show this code to the person you met.');
    if (state === 'accepted') return { accepted: true, personId: String(invite.recipientPersonId) };

    // Claim first. A competing accept/revocation conflicts here and the driver retries with a fresh snapshot.
    const claim = await CardExchange.updateOne({ _id: invite._id, acceptedBy: null, guestReceipt: null, expiresAt: { $gt: new Date() } },
      { $set: { acceptedBy: recipientId } });
    if (!claim.modifiedCount) throw closed();

    const issuer = await publishedCard(invite.issuerId, true);
    if (!issuer || issuer.cardHash !== invite.issuerCardHash) throw unavailable();
    const recipient = await publishedCard(recipientId, true);
    if (!recipient) throw requireCard();
    const event = await publicEvent(invite.eventId);
    // Use per-invite internal ids, separate from its secret URL. Existing identity resolution
    // recognizes a previous LinkedIn capture and preserves the owner's personal notes.
    const issuerPersonId = await capture(invite.issuerId, recipient.card, event, 'exchange-' + invite._id);
    const recipientPersonId = await capture(recipientId, issuer.card, event, 'exchange-' + invite._id);
    await CardExchange.updateOne({ _id: invite._id, acceptedBy: recipientId }, { $set: { issuerPersonId, recipientPersonId } });
    return { accepted: true, personId: String(recipientPersonId) };
  });
}

export async function revokeExchange(token: string, issuerId: string) {
  const digest = tokenHash(token);
  await connectDB();
  const deleted = await CardExchange.deleteOne({ tokenHash: digest, issuerId, acceptedBy: null, guestReceipt: null });
  if (!deleted.deletedCount) throw unavailable();
  return { revoked: true };
}
