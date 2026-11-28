import { describe, expect, it } from 'vitest';
import { folderSettingsPatch } from '../app/folders/[id]/FolderSettingsSheet';
import type { FolderDTO } from '../lib/contacts/types';

describe('folder settings payload', () => {
  const draft = { name: ' Not at an event ', venue: ' Old venue ', note: ' A private reminder ', eventDate: '2026-10-27' };

  it('sends only an editable private note for the implicit general context', () => {
    expect(folderSettingsPatch({ implicit: true } as FolderDTO, draft)).toEqual({ note: 'A private reminder' });
  });

  it('preserves ordinary folder name, venue and IST date edits', () => {
    expect(folderSettingsPatch({ implicit: false } as FolderDTO, draft)).toEqual({
      name: 'Not at an event', venue: 'Old venue', note: 'A private reminder', eventDate: '2026-10-27T12:00:00+05:30',
    });
  });

  it('lets an implicit context note be cleared without sending blank immutable fields', () => {
    expect(folderSettingsPatch({ implicit: true } as FolderDTO, { name: '', venue: '', note: ' ', eventDate: '' })).toEqual({ note: '' });
  });
});
