import mongoose from 'mongoose';
import Contact from '../models/Contact';
import Folder from '../models/Folder';
import Interaction from '../models/Interaction';
import Person from '../models/Person';
import Event from '../models/Event';
import { publicEventScope } from '../events/query';
import { isObjectIdLike } from '../person-types';
import {
  buildPersonRecallFilter,
  personSearchRegex,
  validatePersonRecallParams,
  type PersonQueryParams,
} from './query';

interface RecallFolder {
  _id: unknown;
  userId: string;
  name: string;
  eventId?: unknown;
}

interface RecallContact {
  userId: string;
  folderId?: unknown;
  personId?: unknown;
  contactKey?: string;
  note?: string | null;
}

interface RecallInteraction {
  userId: string;
  personId?: unknown;
  eventId?: unknown;
  note?: string | null;
}

interface RecallLegacyPerson {
  _id: unknown;
  userId: string;
  contactKeys?: string[];
  mergedInto?: unknown;
}

interface RecallMemberships {
  folders: RecallFolder[];
  folderPeople: Map<string, Set<string>>;
  eventPeople: Map<string, Set<string>>;
  notePeople: Set<string>;
}

function id(value: unknown): string | undefined {
  if (value == null) return undefined;
  const string = String(value);
  return isObjectIdLike(string) ? string.toLowerCase() : undefined;
}

function add(map: Map<string, Set<string>>, key: string | undefined, personId: string): void {
  if (!key) return;
  let members = map.get(key);
  if (!members) map.set(key, members = new Set());
  members.add(personId);
}

/** Plain facts in, memberships out. An unresolved legacy capture never creates an identity. */
export function deriveRecallMemberships(
  userId: string,
  folders: readonly RecallFolder[],
  contacts: readonly RecallContact[],
  interactions: readonly RecallInteraction[],
  legacyPeople: readonly RecallLegacyPerson[],
  noteRegex: RegExp | undefined
): RecallMemberships {
  const ownedFolders = folders.filter(folder => folder.userId === userId && id(folder._id));
  const folderById = new Map(ownedFolders.map(folder => [id(folder._id)!, folder]));
  const legacyByKey = new Map<string, Set<string>>();
  for (const person of legacyPeople) {
    const personId = id(person._id);
    if (person.userId !== userId || person.mergedInto != null || !personId) continue;
    for (const key of person.contactKeys ?? []) add(legacyByKey, key, personId);
  }

  const result: RecallMemberships = {
    folders: ownedFolders,
    folderPeople: new Map(),
    eventPeople: new Map(),
    notePeople: new Set(),
  };
  for (const contact of contacts) {
    if (contact.userId !== userId) continue;
    const legacy = contact.contactKey ? legacyByKey.get(contact.contactKey) : undefined;
    const personId = contact.personId == null
      ? (legacy?.size === 1 ? [...legacy][0] : undefined)
      : id(contact.personId);
    if (!personId) continue;
    const folderId = id(contact.folderId);
    const folder = folderId ? folderById.get(folderId) : undefined;
    if (folder) {
      add(result.folderPeople, folderId, personId);
      add(result.eventPeople, id(folder.eventId), personId);
    }
    if (noteRegex && contact.note && noteRegex.test(contact.note)) result.notePeople.add(personId);
  }
  for (const interaction of interactions) {
    const personId = id(interaction.personId);
    if (interaction.userId !== userId || !personId) continue;
    add(result.eventPeople, id(interaction.eventId), personId);
    if (noteRegex && interaction.note && noteRegex.test(interaction.note)) {
      result.notePeople.add(personId);
    }
  }
  return result;
}

/** Eligible ids come from live Person queries with the counted dimension dropped. */
export function recallFacetBuckets(
  context: RecallMemberships,
  eventTitles: ReadonlyMap<string, string>,
  folderEligible: ReadonlySet<string>,
  eventEligible: ReadonlySet<string>
) {
  const count = (members: ReadonlySet<string> | undefined, eligible: ReadonlySet<string>) =>
    [...(members ?? [])].filter(personId => eligible.has(personId)).length;
  const folders = context.folders.map(folder => {
    const folderId = id(folder._id)!;
    const eventId = id(folder.eventId) ?? null;
    return {
      folderId,
      name: folder.name,
      eventId,
      eventTitle: eventId ? eventTitles.get(eventId) ?? null : null,
      count: count(context.folderPeople.get(folderId), folderEligible),
    };
  }).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name) || a.folderId.localeCompare(b.folderId));
  const eventIds = new Set([...context.eventPeople.keys()]);
  for (const folder of folders) if (folder.eventId) eventIds.add(folder.eventId);
  const events = [...eventIds].map(eventId => ({
    eventId,
    title: eventTitles.get(eventId)
      ?? folders.find(folder => folder.eventId === eventId)?.name
      ?? 'Event no longer available',
    count: count(context.eventPeople.get(eventId), eventEligible),
  })).sort((a, b) => b.count - a.count || a.title.localeCompare(b.title) || a.eventId.localeCompare(b.eventId));
  return { folders, events };
}

async function loadRecallMemberships(
  userId: string,
  params: PersonQueryParams,
  includeFacets: boolean
): Promise<RecallMemberships> {
  validatePersonRecallParams(params);
  const rx = personSearchRegex(params.q);
  const folderArms: Record<string, unknown>[] = [];
  if (params.folderId) folderArms.push({ _id: params.folderId });
  if (params.eventId) folderArms.push({ eventId: params.eventId });
  const interactionArms: Record<string, unknown>[] = [];
  if (includeFacets) interactionArms.push({ eventId: { $ne: null } });
  else if (params.eventId) interactionArms.push({ eventId: params.eventId });
  if (rx) interactionArms.push({ note: rx });

  const [folders, interactions] = await Promise.all([
    includeFacets || folderArms.length
      ? Folder.find({ userId, ...(includeFacets ? {} : { $or: folderArms }) })
          .select('userId name eventId').sort({ name: 1, _id: 1 }).lean() as unknown as Promise<RecallFolder[]>
      : Promise.resolve([] as RecallFolder[]),
    interactionArms.length
      ? Interaction.find({ userId, $or: interactionArms })
          .select(`userId personId eventId${rx ? ' note' : ''}`).lean() as unknown as Promise<RecallInteraction[]>
      : Promise.resolve([] as RecallInteraction[]),
  ]);
  const contactArms: Record<string, unknown>[] = [];
  if (folders.length) contactArms.push({ folderId: { $in: folders.map(folder => folder._id) } });
  if (rx) contactArms.push({ note: rx });
  const contacts = includeFacets || contactArms.length
    ? await Contact.find({ userId, ...(includeFacets ? {} : { $or: contactArms }) })
        .select(`userId personId contactKey folderId${rx ? ' note' : ''}`).lean() as unknown as RecallContact[]
    : [];
  const legacyKeys = [...new Set(contacts
    .filter(contact => contact.personId == null && contact.contactKey)
    .map(contact => contact.contactKey!))];
  const legacyPeople = legacyKeys.length
    ? await Person.find({ userId, mergedInto: null, contactKeys: { $in: legacyKeys } })
        .select('userId contactKeys mergedInto').lean() as unknown as RecallLegacyPerson[]
    : [];
  return deriveRecallMemberships(userId, folders, contacts, interactions, legacyPeople, rx);
}

type RecallOverrides = Partial<Pick<PersonQueryParams,
  'company' | 'tag' | 'targetOnly' | 'followUpDue' | 'repeatOnly' | 'folderId' | 'eventId'>>;

/** One scoped read supplies every facet variant; no repeated note or context lookups. */
export async function createPersonRecallResolver(
  userId: string,
  params: PersonQueryParams,
  includeFacets = false
) {
  const context = await loadRecallMemberships(userId, params, includeFacets);
  const objectIds = (ids: ReadonlySet<string> | undefined) =>
    [...(ids ?? [])].map(personId => new mongoose.Types.ObjectId(personId));
  return {
    filter(overrides: RecallOverrides = {}): Record<string, unknown> {
      const narrowed = { ...params, ...overrides };
      return buildPersonRecallFilter(userId, narrowed, {
        eventPersonIds: objectIds(narrowed.eventId ? context.eventPeople.get(narrowed.eventId.toLowerCase()) : undefined),
        folderPersonIds: objectIds(narrowed.folderId ? context.folderPeople.get(narrowed.folderId.toLowerCase()) : undefined),
        notePersonIds: objectIds(context.notePeople),
      });
    },
    async facets(folderEligible: ReadonlySet<string>, eventEligible: ReadonlySet<string>) {
      const eventIds = new Set(context.eventPeople.keys());
      for (const folder of context.folders) {
        const eventId = id(folder.eventId);
        if (eventId) eventIds.add(eventId);
      }
      const events = eventIds.size
        ? await Event.find({ ...publicEventScope(userId), _id: { $in: [...eventIds] } })
            .select('title').lean()
        : [];
      return recallFacetBuckets(context,
        new Map(events.map(event => [String(event._id), event.title as string])),
        folderEligible, eventEligible);
    },
  };
}

export async function resolvePersonRecallFilter(
  userId: string,
  params: PersonQueryParams
): Promise<Record<string, unknown>> {
  return (await createPersonRecallResolver(userId, params)).filter();
}
