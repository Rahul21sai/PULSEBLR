/** Standalone People opens on cards. The smaller event workspace keeps its inline list. */
export function peopleCardView(search: URLSearchParams, embedded: boolean) {
  return !embedded && search.get('view') !== 'list';
}

export function peopleDirectoryHref(filters: URLSearchParams, cardView: boolean) {
  const query = new URLSearchParams(filters);
  if (cardView) query.delete('view');
  else query.set('view', 'list');
  return query.size ? '/people?' + query : '/people';
}

const PREFIX = 'people.';
const PEOPLE_PARAMS = new Set([
  'q', 'company', 'tag', 'folderId', 'eventId',
  'targetOnly', 'followUpDue', 'repeatOnly', 'sort',
]);

export function readWorkspacePeopleParams(search: URLSearchParams): URLSearchParams {
  const people = new URLSearchParams();
  for (const [key, value] of search) {
    if (!key.startsWith(PREFIX)) continue;
    const name = key.slice(PREFIX.length);
    if (PEOPLE_PARAMS.has(name)) people.append(name, value);
  }
  return people;
}

export function mergeWorkspacePeopleParams(
  base: URLSearchParams,
  people: URLSearchParams,
): URLSearchParams {
  const result = new URLSearchParams(base);
  for (const key of [...result.keys()]) {
    if (key.startsWith(PREFIX)) result.delete(key);
  }
  for (const [key, value] of people) {
    if (PEOPLE_PARAMS.has(key)) result.append(`${PREFIX}${key}`, value);
  }
  return result;
}

export function preserveWorkspacePeopleParams(
  current: URLSearchParams,
  generated: URLSearchParams,
): URLSearchParams {
  return mergeWorkspacePeopleParams(generated, readWorkspacePeopleParams(current));
}
