import { isObjectIdLike } from '../person-types';

export const GENERAL_FOLDER_NAME = 'Not at an event';
export const GENERAL_FOLDER_SLUG = '__pulseblr_without_event__';

export function folderEventIdentity(folder: { _id?: unknown; eventId?: unknown; implicit?: boolean } | null | undefined): string | null {
  if (!folder || folder.implicit === true) return null;
  return folder.eventId ? String(folder.eventId) : folder._id ? String(folder._id) : null;
}

export type CaptureContext =
  | { kind: 'folder'; folderId: string }
  | { kind: 'queued-folder'; folderClientId: string }
  | { kind: 'without-event' };

export type CaptureContextResult =
  | { ok: true; value: CaptureContext }
  | { ok: false; error: string; field: string };

export function validateCaptureContext(input: unknown): CaptureContextResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Choose a folder or save without an event.', field: 'folderId' };
  }
  const body = input as Record<string, unknown>;
  if (body.withoutEvent !== undefined && typeof body.withoutEvent !== 'boolean') {
    return { ok: false, error: 'withoutEvent must be true or false.', field: 'withoutEvent' };
  }
  if (body.folderId !== undefined && !isObjectIdLike(body.folderId)) {
    return { ok: false, error: 'Choose a valid folder.', field: 'folderId' };
  }
  if (body.folderClientId !== undefined && (typeof body.folderClientId !== 'string' || !body.folderClientId.trim())) {
    return { ok: false, error: 'Choose a valid pending folder.', field: 'folderClientId' };
  }
  const choices = Number(body.folderId !== undefined) + Number(body.folderClientId !== undefined) + Number(body.withoutEvent === true);
  if (choices !== 1) {
    return { ok: false, error: 'Choose exactly one folder or save without an event.', field: 'folderId' };
  }
  if (body.withoutEvent === true) return { ok: true, value: { kind: 'without-event' } };
  if (typeof body.folderClientId === 'string') {
    return { ok: true, value: { kind: 'queued-folder', folderClientId: body.folderClientId.trim() } };
  }
  return { ok: true, value: { kind: 'folder', folderId: body.folderId as string } };
}

export function canPatchImplicitFolder(input: unknown): boolean {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  return !['name', 'eventId', 'eventDate', 'venue', 'archived', 'implicit', 'slug']
    .some(field => Object.prototype.hasOwnProperty.call(input, field));
}
