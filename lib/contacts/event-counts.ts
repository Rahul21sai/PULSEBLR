export const PERSON_EVENT_ID_PREFIX = 'person:';
export const LEGACY_EVENT_KEY_PREFIX = 'key:';

export interface ContactEventIdentity {
  personId?: { toString(): string } | string | null;
  contactKey?: string | null;
}

export function contactEventIdentityKey(contact: ContactEventIdentity): string {
  return contact.personId ? `${PERSON_EVENT_ID_PREFIX}${String(contact.personId)}` : `${LEGACY_EVENT_KEY_PREFIX}${contact.contactKey ?? ''}`;
}

export interface ContactEventCountGroup {
  identityKey: string;
  primaryKeys: readonly string[];
  count: number;
}

export function indexContactEventCounts(groups: readonly ContactEventCountGroup[]): Map<string, number> {
  const counts = new Map(groups.map(group => [group.identityKey, group.count]));
  const owners = new Map<string, Set<string>>();
  for (const group of groups) for (const key of group.primaryKeys) {
    if (!key) continue;
    const identities = owners.get(key) ?? new Set<string>();
    identities.add(group.identityKey);
    owners.set(key, identities);
  }
  for (const [key, identities] of owners) if (identities.size === 1) {
    counts.set(key, counts.get([...identities][0]) ?? 0);
  }
  return counts;
}

export function contactEventCount(counts: Map<string, number>, contact: ContactEventIdentity): number | undefined {
  return counts.get(contactEventIdentityKey(contact));
}

export function repeatContactFilter(counts: Map<string, number>): Record<string, unknown> {
  const people: string[] = [];
  const legacy: string[] = [];
  for (const [key, count] of counts) {
    if (count <= 1) continue;
    if (key.startsWith(PERSON_EVENT_ID_PREFIX)) people.push(key.slice(PERSON_EVENT_ID_PREFIX.length));
    else if (key.startsWith(LEGACY_EVENT_KEY_PREFIX)) legacy.push(key.slice(LEGACY_EVENT_KEY_PREFIX.length));
  }
  return people.length || legacy.length
    ? { $or: [{ personId: { $in: people } }, { personId: null, contactKey: { $in: legacy } }] }
    : { _id: { $in: [] } };
}
