import { describe, expect, it } from 'vitest';
import { deriveTrackerRelationships, type TrackerRelationshipFacts } from '../lib/tracker/relationship-summary';

const userId = 'recipient';
const base = (): TrackerRelationshipFacts => ({
  entries: [
    { _id: 'entry-a', userId, eventId: 'event-a', connections: [] },
    { _id: 'entry-b', userId, eventId: 'event-b', connections: [] },
  ],
  folders: [
    { _id: 'folder-a', userId, eventId: 'event-a' },
    { _id: 'folder-a2', userId, eventId: 'event-a' },
    { _id: 'folder-b', userId, eventId: 'event-b' },
    { _id: 'other-event', userId, eventId: 'not-tracked' },
  ],
  contacts: [], interactions: [], identities: [], migrated: new Set(),
});

describe('tracked event relationships', () => {
  it('counts distinct people across captures, folders, interactions and tracked events', () => {
    const facts = base();
    facts.contacts = [
      { userId, folderId: 'folder-a', personId: 'one', contactKey: 'li:one' },
      { userId, folderId: 'folder-a2', personId: 'one', contactKey: 'card:one' },
      { userId, folderId: 'folder-b', personId: 'one', contactKey: 'card:one' },
      { userId, folderId: 'other-event', personId: 'outside', contactKey: 'li:outside' },
    ];
    facts.interactions = [
      { userId, personId: 'one', eventId: 'event-a', kind: 'met' },
      { userId, personId: 'two', eventId: 'event-b', kind: 'met' },
      { userId, personId: 'note-only', eventId: 'event-b', kind: 'note' },
    ];
    expect(deriveTrackerRelationships(userId, facts)).toEqual({
      peopleCount: 2,
      events: {
        'event-a': { peopleCount: 1, folderId: 'folder-a' },
        'event-b': { peopleCount: 2, folderId: 'folder-b' },
      },
    });
  });

  it('suppresses migrated legacy rows even if their Contact was moved elsewhere', () => {
    const facts = base();
    facts.entries[0].connections = [{ name: 'Migrated' }, { name: 'Legacy', linkedin: 'linkedin.com/in/legacy' }];
    facts.migrated = new Set(['migrated:entry-a:0']);
    facts.contacts = [{ userId, folderId: 'folder-b', personId: 'legacy', contactKey: 'li:legacy' }];
    const summary = deriveTrackerRelationships(userId, facts);
    expect(summary.peopleCount).toBe(1);
    expect(summary.events['event-a'].peopleCount).toBe(1);
    expect(summary.events['event-b'].peopleCount).toBe(1);
  });

  it('uses canonical identities and the existing strong alias bridge for legacy captures', () => {
    const facts = base();
    facts.contacts = [{ userId, folderId: 'folder-a', personId: 'survivor', contactKey: 'card:source' }];
    facts.identities = [{ personId: 'survivor', aliases: ['card:source', 'li:known'] }];
    facts.entries[1].connections = [{ name: 'Different spelling', linkedin: 'https://linkedin.com/in/Known?fromQR=1' }];
    expect(deriveTrackerRelationships(userId, facts).peopleCount).toBe(1);
  });

  it('never joins a weak legacy name into a source-card person', () => {
    const facts = base();
    facts.contacts = [{ userId, folderId: 'folder-a', personId: 'source', contactKey: 'nm:asha' }];
    facts.identities = [{ personId: 'source', aliases: ['card:cp_AbCdEfGhIjKlMnOpQrSt_9', 'nm:asha'] }];
    facts.entries[1].connections = [{ name: 'Asha' }];
    expect(deriveTrackerRelationships(userId, facts).peopleCount).toBe(2);
  });

  it('declines a shared alias and keeps both source profiles distinct', () => {
    const facts = base();
    facts.contacts = [
      { userId, folderId: 'folder-a', personId: 'one', contactKey: 'card:one' },
      { userId, folderId: 'folder-a', personId: 'two', contactKey: 'card:two' },
    ];
    facts.identities = [
      { personId: 'one', aliases: ['card:one', 'li:shared'] },
      { personId: 'two', aliases: ['card:two', 'li:shared'] },
    ];
    facts.entries[1].connections = [{ name: 'Unresolved', linkedin: 'linkedin.com/in/shared' }];
    expect(deriveTrackerRelationships(userId, facts).peopleCount).toBe(3);
  });

  it('excludes foreign, untracked, implicit and pruned memberships without inventing folders', () => {
    const facts = base();
    facts.entries.push({ _id: 'pruned', userId, eventId: null, connections: [{ name: 'Pruned' }] });
    facts.entries.push({ _id: 'foreign', userId: 'other', eventId: 'foreign-event', connections: [{ name: 'Other' }] });
    facts.folders.push({ _id: 'foreign-folder', userId: 'other', eventId: 'event-a' });
    facts.folders.push({ _id: 'implicit', userId, eventId: 'event-a', implicit: true });
    facts.contacts = [
      { userId: 'other', folderId: 'folder-a', personId: 'foreign' },
      { userId, folderId: 'foreign-folder', personId: 'bad-folder' },
      { userId, folderId: 'implicit', personId: 'off-event' },
      { userId, folderId: 'other-event', personId: 'outside' },
    ];
    facts.interactions = [{ userId: 'other', personId: 'foreign', eventId: 'event-a', kind: 'met' }];
    expect(deriveTrackerRelationships(userId, facts).peopleCount).toBe(0);
    expect(Object.keys(deriveTrackerRelationships(userId, facts).events)).toEqual(['event-a', 'event-b']);
  });

  it('retains archived encounters in counts but chooses only a live owned scan folder', () => {
    const facts = base();
    facts.folders[0].archivedAt = new Date();
    facts.contacts = [{ userId, folderId: 'folder-a', personId: 'one' }];
    const summary = deriveTrackerRelationships(userId, facts);
    expect(summary.events['event-a']).toEqual({ peopleCount: 1, folderId: 'folder-a2' });
    expect(deriveTrackerRelationships(userId, { ...facts, folders: [] }).events['event-a'].folderId).toBeNull();
  });
});
