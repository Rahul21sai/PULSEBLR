import { describe, expect, it } from 'vitest';
import { publicCardToContactFields } from '../lib/cards/to-contact';
import type { PublicCardDTO } from '../lib/contacts/types';

describe('publicCardToContactFields', () => {
  it('carries only a valid published profile identity into recipient-owned capture metadata', () => {
    expect(publicCardToContactFields({ displayName: 'Asha', profileId: 'cp_AbCdEfGhIjKlMnOpQrSt_9' }))
      .toEqual({ name: 'Asha', sourceProfileId: 'cp_AbCdEfGhIjKlMnOpQrSt_9' });
    for (const profileId of [undefined, null, 'google-id', 'AbCdEfGhIjKlMnOpQrSt_9']) {
      expect(publicCardToContactFields({ displayName: 'Asha', profileId })).toEqual({ name: 'Asha' });
    }
  });
  it('captures published Instagram and named links without losing them in the fixed contact form', () => {
    expect(publicCardToContactFields({ displayName: 'Asha', instagram: 'asha.rao', links: [{label:'Project',url:'https://project.example.com/'}] }))
      .toEqual({ name: 'Asha', cardSnapshot: { instagram: 'asha.rao', links: [{label:'Project',url:'https://project.example.com/'}] } });
  });
  it('copies published editable fields and an encounter presentation snapshot', () => {
    const card = {
      displayName: 'Asha Rao', headline: 'Building developer tools', company: 'Example', role: 'Engineer',
      linkedin: 'https://www.linkedin.com/in/asha-rao', x: 'https://x.com/asha',
      github: 'https://github.com/asha', website: 'https://asha.example', email: 'asha@example.test',
      phone: '+919876543210', photoUrl: 'https://images.example/asha.jpg', eventLabel: 'Community evening',
    } as PublicCardDTO;
    expect(publicCardToContactFields(card)).toEqual({
      name: 'Asha Rao', headline: 'Building developer tools', company: 'Example', role: 'Engineer',
      linkedin: 'https://www.linkedin.com/in/asha-rao', x: 'https://x.com/asha',
      github: 'https://github.com/asha', website: 'https://asha.example', email: 'asha@example.test', phone: '+919876543210',
      cardSnapshot: { photoUrl: 'https://images.example/asha.jpg', bio: 'Building developer tools', eventLabel: 'Community evening' },
    });
  });

  it('does not turn absent or blank optional values into empty stored snapshot fields', () => {
    expect(publicCardToContactFields({ displayName: 'Asha', headline: null, website: '', email: '   ' })).toEqual({ name: 'Asha' });
  });

  it('ignores transport URL and private publisher identifiers', () => {
    const card = {
      displayName: 'Asha', url: 'https://pulseblr.example/c/AbCdEfGhIjKlMnOpQrSt_9',
      note: 'Private note', userId: 'publisher', personId: 'publisher-person', folderId: 'publisher-folder',
      clientId: 'token-is-not-an-id', image: 'https://account.example/private.jpg',
      presentation: { folderName: 'Private event' },
    } as PublicCardDTO;
    expect(publicCardToContactFields(card)).toEqual({ name: 'Asha' });
  });
});
