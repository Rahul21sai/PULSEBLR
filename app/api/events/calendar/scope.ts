import TrackerEntry from '@/lib/models/TrackerEntry';
import { ACTIVE_TRACKER_STATUSES } from '@/lib/tracker/validate';

// Filter before pagination and IST bucketing. An empty tracker must match nothing.
// Keep the native ObjectIds because the month aggregation does not cast strings.
export async function myCalendarIds(userId: string) {
  return TrackerEntry.distinct('eventId', {
    userId,
    status: { $in: [...ACTIVE_TRACKER_STATUSES, 'Attended'] },
  });
}
