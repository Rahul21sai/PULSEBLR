export function workspaceRanking<T extends { _id: string }>(events: readonly T[], claimed: ReadonlySet<string>, expanded: boolean): T[] {
  return expanded ? events.filter(event => !claimed.has(event._id)) : [...events];
}
