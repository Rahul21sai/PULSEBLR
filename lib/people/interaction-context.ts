import mongoose from 'mongoose';
import Contact from '../models/Contact';
import Folder from '../models/Folder';
import type { InteractionContext } from '../person-types';
import { GENERAL_FOLDER_NAME } from '../contacts/capture-context';

interface ContextContact { _id: unknown; userId: string; folderId?: unknown }
interface ContextFolder { _id: unknown; userId: string; name?: string; implicit?: boolean }

export function buildInteractionContexts(userId: string, contacts: readonly ContextContact[], folders: readonly ContextFolder[]): Map<string, InteractionContext> {
  const owned = new Map(folders.filter(folder => folder.userId === userId).map(folder => [String(folder._id), folder]));
  const contexts = new Map<string, InteractionContext>();
  for (const contact of contacts) {
    if (contact.userId !== userId || !contact.folderId) continue;
    const folder = owned.get(String(contact.folderId));
    if (!folder) continue;
    contexts.set(String(contact._id), { folderId: String(folder._id), label: folder.implicit ? GENERAL_FOLDER_NAME : folder.name?.trim() || 'Unnamed event', withoutEvent: folder.implicit === true });
  }
  return contexts;
}

export async function loadInteractionContexts(userId: string, contactIds: readonly string[]): Promise<Map<string, InteractionContext>> {
  const ids = [...new Set(contactIds)].filter(id => mongoose.isObjectIdOrHexString(id));
  if (!ids.length) return new Map();
  const contacts = await Contact.find({ userId, _id: { $in: ids } }).select('userId folderId').lean();
  const folders = await Folder.find({ userId, _id: { $in: contacts.map(contact => contact.folderId) } }).select('userId name implicit').lean();
  return buildInteractionContexts(userId, contacts, folders);
}
