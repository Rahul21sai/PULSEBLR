import connectDB from '../mongodb';
import User, { newCardProfileId, newCardToken, type IUser } from '../models/User';
import Folder from '../models/Folder';
import { cardUrl } from '../canonical-origin';
import type { MyCardDTO, PublicCardDTO } from '../contacts/types';
import { projectPublicCard } from './public-card';
import { isCardContextToken } from './input';
import { cardContextUrl } from './share';
import { CARD_PROFILE_ID_PATTERN, isCardProfileId, profileIdForCard } from './profile-id';

export async function ensureOwnerCardIdentity(user: IUser): Promise<IUser> {
  if (!user.card) {
    await User.updateOne({ _id: user._id, $or: [{ card: { $exists: false } }, { card: null }] }, {
      $set: { card: { token: newCardToken(), profileId: newCardProfileId(), enabled: false, revealPhone: false } },
    }, { runValidators: true });
  } else {
    if (!isCardProfileId(user.card.profileId)) {
      await User.updateOne({ _id: user._id, 'card.profileId': { $not: CARD_PROFILE_ID_PATTERN } }, {
        $set: { 'card.profileId': profileIdForCard(user.card, newCardProfileId) },
      }, { runValidators: true });
    }
    if (!user.card.token) {
      await User.updateOne({ _id: user._id, $or: [{ 'card.token': { $exists: false } }, { 'card.token': null }, { 'card.token': '' }] }, {
        $set: { 'card.token': newCardToken() },
      }, { runValidators: true });
    }
  }
  const saved = await User.findById(user._id);
  if (!saved?.card?.token || !isCardProfileId(saved.card.profileId)) throw new Error('Could not initialize card identity');
  return saved;
}

export async function loadPublicCard(token: string, eventToken?: string): Promise<PublicCardDTO | null> {
  if (!/^[a-zA-Z0-9_-]{16,128}$/.test(token)) return null;
  if (eventToken !== undefined && !isCardContextToken(eventToken)) return null;
  await connectDB();
  let user = await User.findOne({ 'card.token': token, 'card.enabled': true }).select('name googleId card').lean();
  if (!user?.card) return null;
  const folder = eventToken !== undefined
    ? await Folder.findOne({ userId: user.googleId, archivedAt: null, implicit: { $ne: true },
      'cardPresentation.publicToken': eventToken, 'cardPresentation.enabled': true })
      .select('userId implicit archivedAt cardPresentation').lean()
    : null;
  if (eventToken !== undefined && !folder) return null;
  if (!isCardProfileId(user.card.profileId)) {
    await User.updateOne({ _id: user._id, 'card.token': token, 'card.enabled': true, 'card.profileId': { $not: CARD_PROFILE_ID_PATTERN } }, {
      $set: { 'card.profileId': profileIdForCard(user.card, newCardProfileId) },
    }, { runValidators: true });
    user = await User.findOne({ _id: user._id, 'card.token': token, 'card.enabled': true }).select('name googleId card').lean();
    if (!user?.card) return null;
    if (!isCardProfileId(user.card.profileId)) throw new Error('Could not initialize published card identity');
  }
  return projectPublicCard(user, folder, eventToken);
}

export async function ownerCardDTO(user: IUser, userId: string, fallbackName?: string | null): Promise<MyCardDTO> {
  const card = user.card;
  const folders = await Folder.find({ userId, implicit: { $ne: true } }).select('name eventId archivedAt cardPresentation').sort({ eventDate: -1, updatedAt: -1 }).lean();
  return {
    profileId: isCardProfileId(card?.profileId) ? card.profileId : null,
    displayName: card?.displayName || fallbackName || user.name || null,
    headline: card?.headline ?? null,
    company: card?.company ?? null,
    role: card?.role ?? null,
    linkedin: card?.linkedin ?? null,
    instagram: card?.instagram ?? null,
    links: card?.links?.map(link => ({ label: link.label, url: link.url })) ?? [],
    x: card?.x ?? null,
    github: card?.github ?? null,
    website: card?.website ?? null,
    email: card?.email ?? null,
    phone: card?.phone ?? null,
    photoUrl: card?.photoUrl ?? null,
    cardStyle: card?.cardStyle ?? 'jade',
    location: card?.location ?? null,
    allowGuestReplies: card?.allowGuestReplies === true,
    revealPhone: card?.revealPhone === true,
    enabled: card?.enabled === true,
    activeFolderId: card?.activeFolderId?.toString() ?? null,
    url: card?.token ? cardUrl(card.token) : null,
    presentations: folders.map(folder => ({
      folderId: folder._id.toString(), eventId: folder.eventId?.toString() ?? null, folderName: folder.name, archived: Boolean(folder.archivedAt),
      enabled: folder.cardPresentation?.enabled === true,
      headline: folder.cardPresentation?.headline ?? null,
      photoUrl: folder.cardPresentation?.photoUrl ?? null,
      eventLabel: folder.cardPresentation?.eventLabel ?? null,
      url: card?.token && folder.cardPresentation?.enabled && !folder.archivedAt && folder.cardPresentation.publicToken
        ? cardContextUrl(cardUrl(card.token), folder.cardPresentation.publicToken) : null,
    })),
  };
}
