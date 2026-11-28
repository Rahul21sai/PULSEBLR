import type { ContactInput, PublicCardDTO } from '../contacts/types';
import { readCardSnapshot } from './snapshot';
import { isCardProfileId } from './profile-id';

type CardContactFields = Pick<ContactInput,
  'name' | 'headline' | 'company' | 'role' | 'linkedin' | 'x' | 'github' | 'website' | 'email' | 'phone' | 'cardSnapshot' | 'sourceProfileId'
>;

export function publicCardToContactFields(card: PublicCardDTO): CardContactFields {
  const fields: CardContactFields = { name: card.displayName };
  if (isCardProfileId(card.profileId)) fields.sourceProfileId = card.profileId;
  for (const key of ['headline', 'company', 'role', 'linkedin', 'x', 'github', 'website', 'email', 'phone'] as const) {
    const value = card[key]?.trim();
    if (value) fields[key] = value;
  }
  const cardSnapshot = readCardSnapshot({ photoUrl: card.photoUrl, bio: fields.headline,
    eventLabel: card.eventLabel, instagram: card.instagram, links: card.links });
  if (cardSnapshot) fields.cardSnapshot = cardSnapshot;
  return fields;
}
