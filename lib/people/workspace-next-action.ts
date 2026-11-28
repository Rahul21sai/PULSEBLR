import type { PersonDTO } from '@/lib/person-types';

export type WorkspaceActionPerson = Pick<PersonDTO, '_id' | 'displayName' | 'nextActionAt' | 'lastInteractionAt'>;
export type WorkspaceNextAction =
  | { kind: 'overdue' | 'recent'; person: WorkspaceActionPerson }
  | { kind: 'capture' };

export function selectWorkspaceNextAction(
  followUp: WorkspaceActionPerson | null,
  recent: WorkspaceActionPerson | null,
  total: number | null,
  now: number,
): WorkspaceNextAction | null {
  if (followUp?.nextActionAt && Date.parse(followUp.nextActionAt) <= now) {
    return { kind: 'overdue', person: followUp };
  }
  if (recent) return { kind: 'recent', person: recent };
  return total === 0 ? { kind: 'capture' } : null;
}
