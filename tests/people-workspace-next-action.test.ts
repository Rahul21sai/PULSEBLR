import { describe, expect, it } from 'vitest';
import { selectWorkspaceNextAction } from '@/lib/people/workspace-next-action';

const now = Date.parse('2026-10-29T06:00:00.000Z');
const recent = { _id: 'recent', displayName: 'Recent person', lastInteractionAt: '2026-10-28T06:00:00.000Z' };
const followUp = { _id: 'followup', displayName: 'Follow-up person', nextActionAt: '2026-10-29T05:00:00.000Z' };

describe('workspace next action priority', () => {
  it('prioritizes an actual overdue follow-up over a recent encounter', () => {
    expect(selectWorkspaceNextAction(followUp, recent, 2, now)).toEqual({ kind: 'overdue', person: followUp });
  });

  it('does not call future scheduled follow-ups overdue', () => {
    expect(selectWorkspaceNextAction({ ...followUp, nextActionAt: '2026-10-30T06:00:00.000Z' }, recent, 2, now)).toEqual({ kind: 'recent', person: recent });
  });

  it('includes the exact due instant and uses the supplied clock', () => {
    const due = { ...followUp, nextActionAt: new Date(now).toISOString() };
    expect(selectWorkspaceNextAction(due, null, null, now)?.kind).toBe('overdue');
    expect(selectWorkspaceNextAction(due, recent, 2, now - 1)?.kind).toBe('recent');
  });

  it('uses first capture only after a successful zero-person result', () => {
    expect(selectWorkspaceNextAction(null, null, 0, now)).toEqual({ kind: 'capture' });
    expect(selectWorkspaceNextAction(null, null, null, now)).toBeNull();
    expect(selectWorkspaceNextAction(null, null, 5, now)).toBeNull();
  });

  it('ignores an invalid follow-up date rather than inventing urgency', () => {
    expect(selectWorkspaceNextAction({ ...followUp, nextActionAt: 'bad' }, recent, 2, now)?.kind).toBe('recent');
  });
});
