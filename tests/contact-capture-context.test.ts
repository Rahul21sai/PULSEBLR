import { describe, expect, it } from 'vitest';
import { canPatchImplicitFolder, validateCaptureContext } from '../lib/contacts/capture-context';

const folderId = '507f1f77bcf86cd799439011';

describe('validateCaptureContext', () => {
  it('accepts a stored folder as the sole context', () => {
    expect(validateCaptureContext({ folderId })).toEqual({ ok: true, value: { kind: 'folder', folderId } });
  });

  it('accepts the existing opaque offline folder key without requiring a UUID', () => {
    expect(validateCaptureContext({ folderClientId: ' diag-folder-1720000000 ' })).toEqual({
      ok: true, value: { kind: 'queued-folder', folderClientId: 'diag-folder-1720000000' },
    });
  });

  it('accepts an explicit off-event capture without an addressable folder', () => {
    expect(validateCaptureContext({ withoutEvent: true })).toEqual({ ok: true, value: { kind: 'without-event' } });
  });

  it('permits an explicit false flag alongside a real folder', () => {
    expect(validateCaptureContext({ folderId, withoutEvent: false })).toEqual({ ok: true, value: { kind: 'folder', folderId } });
  });

  it.each([
    {}, { withoutEvent: false }, { folderId: '' }, { folderId: 'abcdefghijkl' }, { folderId: ` ${folderId}` },
    { folderId: null }, { folderId: 12 }, { folderClientId: '' }, { folderClientId: '   ' },
    { folderClientId: null }, { folderClientId: 12 }, { withoutEvent: 'true' }, { withoutEvent: 1 }, { withoutEvent: null },
    { folderId, folderClientId: 'offline-folder' }, { folderId, withoutEvent: true },
    { folderClientId: 'offline-folder', withoutEvent: true },
    { folderId, folderClientId: 'offline-folder', withoutEvent: true },
    null, undefined, [], 'without-event', 12,
  ])('rejects a missing, malformed or ambiguous capture context: %j', input => {
    const result = validateCaptureContext(input);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.field).toBeTruthy();
      expect(result.error).toBeTruthy();
    }
  });

  it('does not let unrelated input fields select a context or choose its owner', () => {
    expect(validateCaptureContext({ withoutEvent: true, userId: 'another-user', personId: 'another-person', implicit: false }))
      .toEqual({ ok: true, value: { kind: 'without-event' } });
  });
});

describe('canPatchImplicitFolder', () => {
  it('permits private notes without changing the reserved context', () => {
    expect(canPatchImplicitFolder({ note: 'People I met outside an event' })).toBe(true);
  });

  it.each([
    { name: 'Real conference' }, { name: '' }, { eventId: folderId }, { eventId: '' },
    { eventDate: '2026-10-27' }, { venue: 'Conference venue' }, { archived: true }, { archived: false },
    { implicit: false }, { implicit: true }, { note: 'Allowed note', eventId: folderId },
    null, undefined, [], 'invalid',
  ])('rejects converting or hiding the implicit context: %j', input => {
    expect(canPatchImplicitFolder(input)).toBe(false);
  });
});
