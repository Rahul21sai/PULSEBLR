export type EventFolderAction = 'reuse' | 'adopt' | 'skip';
export function eventFolderAction(folder: { eventId?: unknown; implicit?: boolean; archivedAt?: unknown }, eventId: string, adoptUnlinked = true): EventFolderAction {
  if (folder.implicit || folder.archivedAt) return 'skip';
  if (folder.eventId != null) return String(folder.eventId) === eventId ? 'reuse' : 'skip';
  return adoptUnlinked ? 'adopt' : 'skip';
}
export function eventFolderName(name: string, attempt: number): string {
  const suffix = attempt <= 1 ? '' : ` (${attempt})`;
  return `${name.slice(0, 120 - suffix.length)}${suffix}`;
}
