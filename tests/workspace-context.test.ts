import { describe, expect, it } from 'vitest';
import { readWorkspaceEventSelection, writeWorkspaceEventSelection } from '../lib/people/workspace-context';
import { eventFolderAction, eventFolderName } from '../lib/contacts/event-folder';
const id = '507f1f77bcf86cd799439011';
describe('shared workspace context', () => {
  it('loads one canonical event without confusing feed filters', () => {
    expect(readWorkspaceEventSelection(new URLSearchParams(`q=rust&people.eventId=${id.toUpperCase()}`))).toEqual({ kind: 'event', id });
  });
  it('fails closed for a supplied malformed event rather than loading every person', () => {
    expect(readWorkspaceEventSelection(new URLSearchParams('people.eventId=not-an-id'))).toEqual({ kind: 'invalid' });
    expect(readWorkspaceEventSelection(new URLSearchParams())).toEqual({ kind: 'all' });
  });
  it('clears selection without losing either namespace', () => {
    const search = new URLSearchParams(`q=rust&when=week&people.q=payments&people.eventId=${id}`);
    const result = writeWorkspaceEventSelection(search, null);
    expect(result.get('people.eventId')).toBeNull(); expect(result.get('q')).toBe('rust');
    expect(result.get('people.q')).toBe('payments'); expect(search.get('people.eventId')).toBe(id);
    expect(writeWorkspaceEventSelection(result, id).get('people.eventId')).toBe(id);
  });
});
describe('strict contextual folder preparation', () => {
  it('reuses only the same event and excludes reserved or archived contexts', () => {
    expect(eventFolderAction({ eventId: id }, id, false)).toBe('reuse');
    expect(eventFolderAction({ eventId: 'another' }, id, false)).toBe('skip');
    expect(eventFolderAction({ eventId: id, implicit: true }, id)).toBe('skip');
    expect(eventFolderAction({ eventId: id, archivedAt: new Date() }, id)).toBe('skip');
  });
  it('preserves tracker adoption while explicit capture leaves an unrelated manual folder alone', () => {
    expect(eventFolderAction({}, id)).toBe('adopt');
    expect(eventFolderAction({}, id, false)).toBe('skip');
  });
  it('uses bounded human-readable collision names without changing the original label', () => {
    expect(eventFolderName('Meetup', 1)).toBe('Meetup'); expect(eventFolderName('Meetup', 2)).toBe('Meetup (2)');
    expect(eventFolderName('A'.repeat(120), 12)).toHaveLength(120);
    expect(eventFolderName('A'.repeat(120), 12).endsWith(' (12)')).toBe(true);
  });
});
