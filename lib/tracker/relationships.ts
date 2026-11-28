import Contact from '../models/Contact';
import Folder from '../models/Folder';
import Interaction from '../models/Interaction';
import Person from '../models/Person';
import { migratedClientIds } from '../helpers/phase6';
import { followTombstone } from '../people/service';
import { deriveTrackerRelationships, type TrackerRelationshipFacts } from './relationship-summary';

export async function getTrackerRelationships(
  userId: string,
  entries: TrackerRelationshipFacts['entries']
) {
  const eventIds = [...new Set(entries.filter(entry => entry.userId === userId && entry.eventId != null)
    .map(entry => String(entry.eventId)))];
  if (!eventIds.length) return { peopleCount: 0, events: {} };
  const [folders, contacts, interactions, people, migrated] = await Promise.all([
    Folder.find({ userId, eventId: { $in: eventIds }, implicit: { $ne: true } })
      .select('userId eventId implicit archivedAt').sort({ createdAt: 1, _id: 1 }).lean(),
    Contact.find({ userId }).select('userId folderId personId contactKey sourceProfileId').lean(),
    Interaction.find({ userId, kind: 'met', eventId: { $in: eventIds } })
      .select('userId personId eventId kind').lean(),
    Person.find({ userId }).select('userId contactKeys sourceProfileId mergedInto'),
    migratedClientIds(userId, entries),
  ]);
  const byId = new Map(people.map(person => [String(person._id), person]));
  const canonical = new Map(await Promise.all(people.map(async person => {
    const owner = await followTombstone(person, async (id, ownerId) =>
      ownerId === userId ? byId.get(String(id)) ?? null : null);
    return [String(person._id), String(owner._id)] as const;
  })));
  const personId = (id: unknown) => id == null ? undefined : canonical.get(String(id));
  return deriveTrackerRelationships(userId, {
    entries, folders,
    contacts: contacts.map(contact => ({ ...contact, personId: personId(contact.personId) })),
    interactions: interactions.map(interaction => ({ ...interaction, personId: personId(interaction.personId) })),
    identities: people.map(person => ({
      personId: canonical.get(String(person._id)), aliases: person.contactKeys,
      sourceProfileId: person.sourceProfileId,
    })),
    migrated,
  });
}
