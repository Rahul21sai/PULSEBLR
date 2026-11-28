import { contactEventIdentityKey, type ContactEventIdentity } from '../contacts/event-counts';
import { contactKeyTier, deriveContactKey } from '../scan/contact-key';
import { coerceLinkedInInput } from '../scan/linkedin';
import { isSourceAwareIdentity } from '../people/identity-resolution';

export interface RepeatIdentityOwner extends ContactEventIdentity {
  aliases?: readonly string[];
  sourceProfileId?: string | null;
}

/** Bridge old tracker keys only when the recipient's saved evidence has exactly one owner. */
export function repeatIdentityBridge(owners: readonly RepeatIdentityOwner[]): Map<string, string> {
  const candidates = new Map<string, Set<string>>();
  const sourceIdentities = new Set(owners.filter(owner => isSourceAwareIdentity({
    sourceProfileId: owner.sourceProfileId,
    contactKeys: [...(owner.contactKey ? [owner.contactKey] : []), ...(owner.aliases ?? [])],
  })).map(contactEventIdentityKey));
  for (const owner of owners) {
    const identity = contactEventIdentityKey(owner);
    for (const key of [owner.contactKey, ...(owner.aliases ?? [])]) {
      if (!key) continue;
      if (contactKeyTier(key) === 'name' && sourceIdentities.has(identity)) continue;
      const identities = candidates.get(key) ?? new Set<string>();
      identities.add(identity);
      candidates.set(key, identities);
    }
  }
  const bridge = new Map<string, string>();
  for (const [key, identities] of candidates) {
    if (identities.size === 1) bridge.set(key, [...identities][0]);
  }
  return bridge;
}

export function legacyTrackerContactKey(connection: { name?: string | null; linkedin?: string | null }): string {
  return deriveContactKey({ name: connection.name, linkedinSlug: coerceLinkedInInput(connection.linkedin ?? '')?.slug });
}
