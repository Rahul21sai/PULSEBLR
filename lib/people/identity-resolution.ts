import { CARD_PROFILE_ID_PATTERN, cardProfileKey, isCardProfileId } from '../cards/profile-id';
import { contactKeyTier } from '../scan/contact-key';

export interface IdentityCandidate {
  id: string;
  contactKeys: readonly string[];
  sourceProfileId?: string | null;
}

export interface CardIdentityPlan {
  personId: string | null;
  aliasKeys: string[];
  conflictIds: string[];
}
export const CARD_PROFILE_KEY_PATTERN = new RegExp(`^card:${CARD_PROFILE_ID_PATTERN.source.slice(1)}`);

export function isSourceAwareIdentity(person: { sourceProfileId?: unknown; contactKeys?: readonly string[] }): boolean {
  return isCardProfileId(person.sourceProfileId) || (person.contactKeys ?? []).some(key => contactKeyTier(key) === 'card');
}

export function sourceAwareAliasKeys(keys: readonly string[]): string[] {
  return keys.filter(key => contactKeyTier(key) !== 'name');
}

export function mayAppendPersonKey(person: { sourceProfileId?: unknown; contactKeys?: readonly string[] }, key: string): boolean {
  return contactKeyTier(key) !== 'name' || !isSourceAwareIdentity(person);
}

export function planCardIdentity(profileId: string, aliases: readonly string[], candidates: readonly IdentityCandidate[], claimedPersonId?: string | null): CardIdentityPlan {
  const profileKey = cardProfileKey(profileId);
  if (!profileKey) return { personId: null, aliasKeys: [], conflictIds: [] };
  const strongKeys = [...new Set(aliases.filter(key => /^(?:li|em|ph):.+/.test(key)))];
  const aliasKeys = [profileKey, ...strongKeys];
  const matches = candidates.filter(candidate => candidate.id === claimedPersonId ||
    candidate.sourceProfileId === profileId || candidate.contactKeys.includes(profileKey) ||
    strongKeys.some(key => candidate.contactKeys.includes(key)));
  const unique = [...new Map(matches.map(candidate => [candidate.id, candidate])).values()];
  const source = unique.find(candidate => candidate.id === claimedPersonId) ??
    unique.find(candidate => candidate.sourceProfileId === profileId || candidate.contactKeys.includes(profileKey));
  if (source) return { personId: source.id, aliasKeys, conflictIds: unique.filter(candidate => candidate.id !== source.id).map(candidate => candidate.id) };
  if (unique.length !== 1) return { personId: null, aliasKeys, conflictIds: unique.map(candidate => candidate.id) };
  const candidate = unique[0];
  if ((candidate.sourceProfileId && candidate.sourceProfileId !== profileId) ||
    candidate.contactKeys.some(key => key.startsWith('card:') && key !== profileKey)) {
    return { personId: null, aliasKeys, conflictIds: [candidate.id] };
  }
  const tiers = ['li:', 'em:', 'ph:'];
  const bestMatch = tiers.findIndex(prefix => strongKeys.some(key => key.startsWith(prefix) && candidate.contactKeys.includes(key)));
  const contradiction = tiers.slice(0, bestMatch).some(prefix =>
    strongKeys.some(key => key.startsWith(prefix) && !candidate.contactKeys.includes(key)) &&
    candidate.contactKeys.some(key => key.startsWith(prefix)));
  return contradiction
    ? { personId: null, aliasKeys, conflictIds: [candidate.id] }
    : { personId: candidate.id, aliasKeys, conflictIds: [] };
}

export function mergeAddedKeys(winner: readonly string[], loser: readonly string[]): string[] {
  return loser.filter(key => !winner.includes(key));
}

export function unmergeContactFilter(userId: string, winnerId: string, loserKeys: readonly string[], originalIds?: readonly string[], addedKeys?: readonly string[]): Record<string, unknown> {
  if (originalIds === undefined) return { userId, personId: winnerId, contactKey: { $in: [...loserKeys] } };
  const sourceKeys = loserKeys.filter(key => key.startsWith('card:') && isCardProfileId(key.slice(5)));
  const legacyKeys = (addedKeys ?? []).filter(key => !key.startsWith('card:'));
  return { userId, personId: winnerId, $or: [
    { _id: { $in: [...originalIds] } },
    { sourceProfileId: { $in: sourceKeys.map(key => key.slice(5)) } },
    { contactKey: { $in: sourceKeys } },
    { sourceProfileId: null, contactKey: { $in: legacyKeys } },
  ] };
}

export function sharedKeyConflictIsReviewable(key: string, people: readonly IdentityCandidate[]): boolean {
  return ['linkedin', 'email', 'phone'].includes(contactKeyTier(key)) && people.some(person =>
    isCardProfileId(person.sourceProfileId) || person.contactKeys.some(value => value.startsWith('card:') && isCardProfileId(value.slice(5))));
}
