import { describe, expect, it } from 'vitest';
import { pickWritable, contactToDTO } from '@/lib/contacts/service';
import { derivePersonFields } from '@/lib/people/service';

describe('encounter card snapshots', () => {
  it('preserves published Instagram and labelled links without accepting unsafe URLs or private fields', () => {
    expect(pickWritable({ cardSnapshot: {
      instagram: '@Asha.Rao', links: [
        { label: '  Project  ', url: 'https://project.example.com', ownerId: 'private' },
        { label: 'Unsafe', url: 'javascript:alert(1)' },
      ],
    } })).toHaveProperty('cardSnapshot', {
      instagram: 'asha.rao', links: [{ label: 'Project', url: 'https://project.example.com/' }],
    });
  });

  it('keeps a captured custom-link list independent of later edits to the source object', () => {
    const source = { links: [{ label: 'Project', url: 'https://project.example.com' }] };
    const captured = pickWritable({ cardSnapshot: source });
    source.links[0].label = 'Changed later';
    expect(captured).toHaveProperty('cardSnapshot.links', [{ label: 'Project', url: 'https://project.example.com/' }]);
  });
  it('keeps only published snapshot fields and bounds their lengths', () => {
    const fields = pickWritable({ cardSnapshot: {
      photoUrl: 'https://images.example.com/face.jpg', bio: '  Engineer  ',
      eventLabel: '  Community evening  ', ownerId: 'private', folderId: 'private',
    } });
    expect(fields).toHaveProperty('cardSnapshot', {
      photoUrl: 'https://images.example.com/face.jpg', bio: 'Engineer', eventLabel: 'Community evening',
    });
    expect(pickWritable({ cardSnapshot: { bio: 'a'.repeat(301), eventLabel: 'b'.repeat(121) } }))
      .toHaveProperty('cardSnapshot', { bio: 'a'.repeat(300), eventLabel: 'b'.repeat(120) });
  });

  it('discards unsafe photo URLs without losing the encounter bio', () => {
    expect(pickWritable({ cardSnapshot: { photoUrl: 'javascript:alert(1)', bio: 'Builder' } }))
      .toHaveProperty('cardSnapshot', { bio: 'Builder' });
  });

  it('returns a saved snapshot in the contact DTO without inventing one for legacy rows', () => {
    const base = { _id: 'contact', folderId: 'folder' } as unknown as Parameters<typeof contactToDTO>[0];
    expect(contactToDTO(base).cardSnapshot).toBeNull();
    expect(contactToDTO({ ...base, cardSnapshot: { bio: 'Earlier introduction' } }).cardSnapshot)
      .toEqual({ bio: 'Earlier introduction' });
  });

  it('derives the latest available portrait without erasing an earlier portrait on a plain QR capture', () => {
    const contacts = [
      { name: 'A person', scannedAt: new Date('2026-01-01'), cardSnapshot: { photoUrl: 'https://images.example.com/old.jpg' } },
      { name: 'A person', scannedAt: new Date('2026-02-01'), cardSnapshot: { photoUrl: 'https://images.example.com/new.jpg' } },
      { name: 'A person', scannedAt: new Date('2026-03-01') },
    ];
    expect(derivePersonFields(contacts)).toHaveProperty('photoUrl', 'https://images.example.com/new.jpg');
    expect(contacts[0].cardSnapshot?.photoUrl).toBe('https://images.example.com/old.jpg');
  });
});
