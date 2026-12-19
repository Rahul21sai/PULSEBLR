import { MAX_FUTURE_START_DAYS, scrapedEnd } from '../events/date-range';

export interface StoredDates {
  startDateTime: Date;
  endDateTime?: Date | null;
  registrationDeadline?: Date | null;
}

export interface PublishedListing extends StoredDates {
  dateOnlyStart?: boolean;
  title: string;
  source: string;
  sourceUrl: string;
}

const day = 86_400_000;
const finite = (date: unknown): date is Date => date instanceof Date && Number.isFinite(+date);

export function dateIssues(row: StoredDates, now: number) {
  const { startDateTime: start, endDateTime: end, registrationDeadline: deadline } = row;
  const issues: string[] = [];
  if (!finite(start)) issues.push('invalidStart');
  else if (+start > now + MAX_FUTURE_START_DAYS * day) issues.push('distantStart');
  if (end != null) {
    if (!finite(end)) issues.push('invalidEnd');
    else if (finite(start)) {
      if (end < start) issues.push('reversed');
      else if (+end === +start) issues.push('sameInstant');
      else if (!scrapedEnd(start, end)) issues.push('longSpan');
    }
  }
  if (deadline != null) {
    if (!finite(deadline)) issues.push('invalidDeadline');
    else if (finite(end) && deadline > end) issues.push('deadlineAfterEnd');
  }
  return issues;
}

// Use for both the read and the conditional write. A published member
// submission still belongs to that member, even after approval.
export const scrapedPublicOnly = {
  source: { $type: 'string' as const, $ne: 'manual' },
  createdByUserId: { $exists: false },
  deletedAt: null,
  supersededBy: null,
  $or: [{ visibility: 'public' }, { visibility: { $exists: false } }],
};

export function needsEndRepair(row: StoredDates) {
  return finite(row.startDateTime) && row.endDateTime != null &&
    (!finite(row.endDateTime) || row.endDateTime < row.startDateTime);
}
