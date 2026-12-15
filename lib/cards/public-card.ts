import type { CardLink, PublicCardDTO } from '../contacts/types';
import { MAX_CARD_LINKS, isCardContextToken, normalizeCardLink, normalizeInstagramHandle, normalizeNamedCardLink, normalizePhotoUrl } from './input';
import { isCardProfileId } from './profile-id';

interface Presentation {
  publicToken?: string;
  enabled?: boolean;
  headline?: string | null;
  photoUrl?: string | null;
  eventLabel?: string | null;
}

interface BaseCard extends Omit<PublicCardDTO, 'displayName' | 'eventLabel'> {
  displayName?: string | null;
  enabled?: boolean;
  revealPhone?: boolean;
  activeFolderId?: { toString(): string } | string | null;
}

interface PublicCardSource {
  name?: string | null;
  googleId?: string;
  card?: BaseCard;
}

interface PresentationFolder {
  _id: { toString(): string } | string;
  userId: string;
  name?: string;
  archivedAt?: unknown;
  implicit?: boolean;
  cardPresentation?: Presentation;
}

export function resolveCardPresentation(base: Pick<BaseCard, 'headline' | 'photoUrl'>, presentation?: Presentation): Pick<PublicCardDTO, 'headline' | 'photoUrl' | 'eventLabel'> {
  const published = presentation?.enabled === true ? presentation : undefined;
  return {
    headline: published?.headline?.trim() || base.headline?.trim() || null,
    photoUrl: normalizePhotoUrl(published?.photoUrl) || normalizePhotoUrl(base.photoUrl) || null,
    eventLabel: published?.eventLabel?.trim() || null,
  };
}

export function projectPublicCard(user: PublicCardSource, folder?: PresentationFolder | null, eventToken?: string): PublicCardDTO | null {
  const card = user.card;
  if (card?.enabled !== true) return null;
  const owned = folder && folder.userId === user.googleId && !folder.archivedAt && !folder.implicit;
  if (eventToken !== undefined && (!isCardContextToken(eventToken) || !owned ||
    folder.cardPresentation?.enabled !== true || folder.cardPresentation.publicToken !== eventToken)) return null;
  const presentation = owned && eventToken !== undefined
    ? folder.cardPresentation : undefined;
  return {
    profileId: isCardProfileId(card.profileId) ? card.profileId : null,
    displayName: card.displayName?.trim() || user.name?.trim() || 'PulseBLR user',
    ...resolveCardPresentation(card, presentation),
    cardStyle: card.cardStyle ?? 'jade',
    location: card.location?.trim() || null,
    allowGuestReplies: card.allowGuestReplies === true,
    company: card.company || null,
    role: card.role || null,
    linkedin: card.linkedin ? normalizeCardLink(card.linkedin) || null : null,
    instagram: normalizeInstagramHandle(card.instagram) || null,
    links: Array.isArray(card.links) ? card.links.map(normalizeNamedCardLink).filter((link): link is CardLink => Boolean(link)).slice(0, MAX_CARD_LINKS) : [],
    x: card.x || null,
    github: card.github || null,
    website: card.website ? normalizeCardLink(card.website) || null : null,
    email: card.email || null,
    phone: card.revealPhone === true ? card.phone || null : null,
  };
}

export function publicCardWebLinks(card: PublicCardDTO): CardLink[] {
  const links: CardLink[] = [];
  const add = (label: string, value: string | null | undefined) => {
    const url = value ? normalizeCardLink(value) : undefined;
    if (url) links.push({ label, url });
  };
  add('LinkedIn', card.linkedin);
  const instagram = normalizeInstagramHandle(card.instagram);
  if (instagram) add('Instagram', `https://www.instagram.com/${instagram}/`);
  if (card.x && /^[a-z0-9_-]{1,100}$/i.test(card.x)) add(`@${card.x}`, `https://x.com/${card.x}`);
  if (card.github && /^[a-z0-9_-]{1,100}$/i.test(card.github)) add(card.github, `https://github.com/${card.github}`);
  add('Website', card.website);
  for (const candidate of Array.isArray(card.links) ? card.links.slice(0, MAX_CARD_LINKS) : []) {
    const link = normalizeNamedCardLink(candidate);
    if (link) links.push(link);
  }
  return links;
}
