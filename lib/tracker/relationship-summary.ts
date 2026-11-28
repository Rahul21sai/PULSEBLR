import { legacyTrackerContactKey, repeatIdentityBridge, type RepeatIdentityOwner } from '../helpers/repeat-identity';
import { contactEventIdentityKey } from '../contacts/event-counts';

export interface TrackerEventRelationships { peopleCount: number; folderId: string | null }
export interface TrackerRelationships {
  peopleCount: number;
  events: Record<string, TrackerEventRelationships>;
}
export interface TrackerRelationshipFacts {
  entries: Array<{ _id: unknown; userId: string; eventId?: unknown; connections?: Array<{ name?: string | null; linkedin?: string | null }> }>;
  folders: Array<{ _id: unknown; userId: string; eventId?: unknown; implicit?: boolean; archivedAt?: unknown }>;
  contacts: Array<RepeatIdentityOwner & { userId: string; folderId?: unknown }>;
  interactions: Array<{ userId: string; personId?: unknown; eventId?: unknown; kind: string }>;
  identities: RepeatIdentityOwner[];
  migrated: ReadonlySet<string>;
}

export function deriveTrackerRelationships(userId: string, facts: TrackerRelationshipFacts): TrackerRelationships {
  const entries = facts.entries.filter(entry => entry.userId === userId && entry.eventId != null);
  const memberships = new Map(entries.map(entry => [String(entry.eventId), new Set<string>()]));
  const events: TrackerRelationships['events'] = Object.fromEntries(
    [...memberships.keys()].map(eventId => [eventId, { peopleCount: 0, folderId: null }])
  );
  const folders = facts.folders.filter(folder => folder.userId === userId && !folder.implicit
    && folder.eventId != null && memberships.has(String(folder.eventId)));
  const folderEvents = new Map(folders.map(folder => [String(folder._id), String(folder.eventId)]));
  for (const folder of folders) {
    const event = events[String(folder.eventId)];
    if (!event.folderId && !folder.archivedAt) event.folderId = String(folder._id);
  }
  const contacts = facts.contacts.filter(contact => contact.userId === userId);
  const bridge = repeatIdentityBridge([...contacts, ...facts.identities]);
  const add = (eventId: unknown, identity: string) => {
    if (eventId != null && identity && identity !== 'key:') memberships.get(String(eventId))?.add(identity);
  };
  for (const contact of contacts) add(folderEvents.get(String(contact.folderId)), contactEventIdentityKey(contact));
  for (const interaction of facts.interactions) {
    if (interaction.userId === userId && interaction.kind === 'met' && interaction.personId) {
      add(interaction.eventId, contactEventIdentityKey({ personId: String(interaction.personId) }));
    }
  }
  for (const entry of entries) {
    for (const [index, connection] of (entry.connections ?? []).entries()) {
      if (!connection.name?.trim() || facts.migrated.has(`migrated:${String(entry._id)}:${index}`)) continue;
      const key = legacyTrackerContactKey(connection);
      add(entry.eventId, bridge.get(key) ?? contactEventIdentityKey({ contactKey: key }));
    }
  }
  const people = new Set<string>();
  for (const [eventId, members] of memberships) {
    events[eventId].peopleCount = members.size;
    for (const member of members) people.add(member);
  }
  return { peopleCount: people.size, events };
}
