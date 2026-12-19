import { parseEventDateTime } from './manual-input';

export type RegistrationStatus = 'Sold out' | 'Waitlist' | 'Registration closed' | null;

interface RegistrationFields {
  soldOut?: boolean | null;
  registrationState?: 'waitlist' | 'closed';
  registrationDeadline?: Date | string | null;
}

/** Source dates without a clock include the entire Bengaluru calendar day. */
export function registrationDeadlineDate(raw?: Date | string | null): Date | undefined {
  if (!raw) return undefined;
  if (raw instanceof Date) return Number.isFinite(+raw) ? raw : undefined;
  const value = raw.trim();
  return parseEventDateTime(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value + 'T23:59:59.999+05:30' : value);
}

export function registrationStatus(event: RegistrationFields, now = new Date()): RegistrationStatus {
  if (event.soldOut) {
    if (event.registrationState === 'closed') return 'Registration closed';
    if (event.registrationState === 'waitlist') return 'Waitlist';
    return 'Sold out';
  }
  const deadline = registrationDeadlineDate(event.registrationDeadline);
  return deadline && deadline < now ? 'Registration closed' : null;
}

/** Mongo stores deadlines as instants. A missing field and null both match the first clause. */
export function availableRegistrationFilter(now: Date) {
  return {
    soldOut: { $ne: true },
    $or: [{ registrationDeadline: null }, { registrationDeadline: { $gte: now } }],
  };
}
