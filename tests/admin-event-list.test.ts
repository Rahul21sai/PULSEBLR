import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import sift from 'sift';
import { managedEventFilter, type EventScope } from '@/lib/admin/event-list';
import { stripComments } from './support/strip-comments';

const NOW = new Date('2026-11-29T06:00:00Z');
const later = new Date('2026-11-30T06:00:00Z');
const earlier = new Date('2026-11-28T06:00:00Z');
const event = { _id: 'abc', title: 'Systems meetup', startDateTime: later };

function matches(scope: EventScope, q = '', id: string | null = null) {
  return sift(managedEventFilter(scope, q, id) as Parameters<typeof sift>[0]);
}

describe('managed event listing', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
  afterEach(() => { vi.useRealTimers(); });

  it('includes an unclassified legacy event in non-tech and keeps tech separate', () => {
    const tech = { ...event, isTechEvent: true };
    const other = { ...event, isTechEvent: false };
    expect([event, tech, other].filter(matches('other'))).toEqual([event, other]);
    expect([event, tech, other].filter(matches('tech'))).toEqual([tech]);
    expect([event, tech, other].filter(matches('all'))).toHaveLength(3);
  });

  it('combines text search, scope and the public feed’s ongoing window', () => {
    const ongoing = { ...event, startDateTime: earlier, endDateTime: later };
    const ended = { ...event, startDateTime: earlier };
    const otherTitle = { ...event, title: 'Biology' };
    expect([ongoing, ended, event, otherTitle].filter(matches('other', 'sys'))).toEqual([ongoing, event]);
  });

  it('keeps private, pending and removed events out of direct links and lists', () => {
    const unavailable = [{ visibility: 'private' }, { visibility: 'pending' }, { deletedAt: earlier }]
      .map(fields => ({ ...event, ...fields }));
    expect(unavailable.filter(matches('all'))).toEqual([]);
    expect(unavailable.filter(matches('all', '', event._id))).toEqual([]);
    expect(matches('tech', '', event._id)({ ...event, startDateTime: earlier })).toBe(true);
    expect(matches('all', '', 'another')(event)).toBe(false);
  });
});

describe('event manager uses the public scope throughout an action', () => {
  function source(path: string) {
    return stripComments(readFileSync(new URL('../' + path, import.meta.url), 'utf8'));
  }

  it('scopes the before-snapshot and atomic event changes, including forced deletion', () => {
    const mutations = source('app/api/admin/events/[id]/route.ts');
    expect(mutations.match(/const target = corpusFilter\(\{ _id: id \}\);/g)).toHaveLength(2);
    expect(mutations).toContain('Event.findOne(target, projection)');
    expect(mutations).toContain('Event.findOneAndUpdate(target,');
    expect(mutations).toContain('Event.findOne(target).lean()');
    expect(mutations).toContain('Event.updateOne(target,');
    expect(mutations).toContain("...visibilityClause(null), deletedAt: { $type: 'date' }");
  });

  it('limits the impact preview to events in the same corpus and restores only public records', () => {
    const impact = source('lib/admin/impact.ts');
    expect(impact).toMatch(/Event\.find\(\s*corpusFilter\(\{ _id: \{ \$in: ids \} \}\)/);
    const undo = source('app/api/admin/audit/undo/route.ts');
    expect(undo).toContain("snapshot.visibility !== undefined && snapshot.visibility !== 'public'");
    expect(undo).toContain('_id: snapshot._id as string, ...visibilityClause(null)');
    expect(undo).toContain('Event.updateOne(corpusFilter({ _id: row.targetId })');
  });
});
