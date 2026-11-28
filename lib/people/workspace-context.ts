import { isObjectIdLike } from '../person-types';
import type { InteractionDTO } from '../person-types';
import { shortDateIST } from '../format';

export const WORKSPACE_EVENT_PARAM = 'people.eventId';
export const PEOPLE_FOLLOW_UPS_PATH = '/people?followUpDue=true';

export function peopleForEventPath(eventId: string): string {
  return `/people?${new URLSearchParams({ eventId })}`;
}

export function captureReturnPath(destination: string, currentPath: string, currentSearch: string): string {
  const target = new URL(destination, 'http://pulseblr.local');
  if (target.pathname === '/') {
    const search = new URLSearchParams(currentPath === '/' ? currentSearch : target.search);
    for (const key of [...search.keys()]) if (key.startsWith('people.')) search.delete(key);
    target.search = search.toString();
    if (target.hash === '#workspace-people') target.hash = '';
  }
  return target.pathname + target.search + target.hash;
}
export type WorkspaceEventSelection = { kind: 'all' } | { kind: 'event'; id: string } | { kind: 'invalid' };

export function readWorkspaceEventSelection(search: URLSearchParams): WorkspaceEventSelection {
  const id = search.get(WORKSPACE_EVENT_PARAM);
  if (id === null || id === '') return { kind: 'all' };
  return isObjectIdLike(id) ? { kind: 'event', id: id.toLowerCase() } : { kind: 'invalid' };
}

export function writeWorkspaceEventSelection(search: URLSearchParams, eventId: string | null): URLSearchParams {
  const result = new URLSearchParams(search);
  if (eventId === null) result.delete(WORKSPACE_EVENT_PARAM);
  else if (isObjectIdLike(eventId)) result.set(WORKSPACE_EVENT_PARAM, eventId.toLowerCase());
  else throw new Error('Invalid workspace event');
  return result;
}

export function validWorkspaceEventId(value: unknown): value is string { return isObjectIdLike(value); }

export function selectedEventEncounter(context: { id: string; title: string }, recent: readonly InteractionDTO[]): { lead: string; when: string | null } {
  const matching = recent.find(item => item.kind === 'met' && item.eventId === context.id);
  return { lead: `Met at ${context.title}`, when: matching ? shortDateIST(matching.eventStartAt || matching.at) : null };
}
