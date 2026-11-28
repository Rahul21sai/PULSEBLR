export function isCardProfileId(value: unknown): value is string {
  return typeof value === 'string' && CARD_PROFILE_ID_PATTERN.test(value);
}

export function cardProfileKey(id: unknown): string | null {
  return isCardProfileId(id) ? `card:${id}` : null;
}

export const CARD_PROFILE_ID_PATTERN = /^cp_[A-Za-z0-9_-]{22}$/;

export function profileIdForCard(card: { profileId?: unknown }, create: () => string): string {
  if (isCardProfileId(card.profileId)) return card.profileId;
  const id = create();
  if (!isCardProfileId(id)) throw new Error('Invalid generated card profile identity');
  return id;
}
