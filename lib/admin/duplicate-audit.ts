import { isNearTwin, NEAR_TWIN_QUERY_WINDOW_MS, type MatchSighting } from '../scrapers/core/event-match';

/** Read-only audit. Keep individual pairs so a date-only listing cannot join two distinct shows. */
export function findDuplicateCandidates<T extends MatchSighting>(sightings: readonly T[], maxPairs = Infinity): [T, T][] {
  const rows = [...sightings].sort((a, b) => +a.startDateTime - +b.startDateTime);
  const pairs: [T, T][] = [];
  for (let i = 0; i < rows.length; i++) {
    const first = rows[i];
    for (let j = i + 1; j < rows.length; j++) {
      const second = rows[j];
      if (+second.startDateTime - +first.startDateTime > NEAR_TWIN_QUERY_WINDOW_MS) break;
      if (!isNearTwin(first, second)) continue;
      if (pairs.length >= maxPairs) throw new Error('Candidate limit exceeded. No partial counts were produced.');
      pairs.push([first, second]);
    }
  }
  return pairs;
}
