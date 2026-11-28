import { isObjectIdLike } from '../person-types';

export type CapturePreparation = { kind: 'stale' } | { kind: 'missing' } | { kind: 'existing'; folderId: string } | { kind: 'invalid' };
export async function readCapturePreparation(body: Promise<unknown>, eventId: string, current: () => boolean): Promise<CapturePreparation> {
  const value = await body.catch(() => null);
  if (!current()) return { kind: 'stale' };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { kind: 'invalid' };
  const folder = (value as { folder?: { _id?: unknown; eventId?: unknown } | null }).folder;
  if (folder === null) return { kind: 'missing' };
  return folder && isObjectIdLike(folder._id) && folder.eventId === eventId ? { kind: 'existing', folderId: folder._id } : { kind: 'invalid' };
}
