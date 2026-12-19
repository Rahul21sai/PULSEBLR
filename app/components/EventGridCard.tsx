'use client';
import Link from 'next/link';

import { FeedEvent } from '@/lib/event-types';
import { timeIST, dayLabelIST, shortDateIST, dayKeyIST, isHappeningNow } from '@/lib/format';
import CardTilt from './cards/CardTilt';
import EventCover from './EventCover';
import { loginHref } from '@/lib/auth-callback-url';
import SaveButton from './SaveButton';
import styles from './EventRow.module.css';
// Imported from the list row rather than copied or given its own file: which facts a card may state
// is ONE decision, and two copies of it would drift the way the two copies of the `>= 70 ? 3`
// threshold already had. It is also what keeps the view toggle honest — grid changes the SHAPE of
// the list, never what it tells you.
import { EventFactsLine } from './EventRow';
import { TIME_TBA, startTimeKnown } from '@/lib/events/time-known';

/** On phones, keep the decision details and Save together above the poster. */
export default function EventGridCard({ event, preview = false }: { event: FeedEvent; preview?: boolean }) {
  const detail = `/events/${event._id}`;
  const href = preview ? loginHref(detail) : detail;
  const action = preview ? 'Sign in to view' : 'View event';
  const timeKnown = startTimeKnown(event);
  const live = timeKnown && isHappeningNow(event.startDateTime, event.endDateTime);
  const date = dayLabelIST(event.startDateTime) + (
    event.endDateTime && dayKeyIST(event.startDateTime) !== dayKeyIST(event.endDateTime)
      ? ' – ' + shortDateIST(event.endDateTime) : ''
  );
  const time = timeKnown ? `${timeIST(event.startDateTime)} IST` : TIME_TBA;

  return (
    <CardTilt as="article" className={`discovery-card group flex h-full min-w-0 flex-col ${styles.card}`}>
      <div className="event-card-body flex min-w-0 flex-col gap-2 sm:flex-1">
        <time dateTime={timeKnown ? event.startDateTime : dayKeyIST(event.startDateTime)} className="event-card-when ty-meta">
          {live && <strong className="text-[var(--live)]">Happening now · </strong>}
          <span>{date}</span> · {time}
        </time>
        <h3 className="ty-row-title text-[var(--ink)]">
          <Link href={href} className="block break-words hover:text-[var(--accent)] hover:underline sm:line-clamp-2">
            {event.title}
          </Link>
        </h3>
        <EventFactsLine event={event} showVenue />
        <div className={`${styles.cardActions} sm:mt-auto`}>
          <Link href={href} aria-label={`${action} · ${event.title}`}>
            {action}
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 12h16M13 5l7 7-7 7" />
            </svg>
          </Link>
          <SaveButton eventId={event._id} initiallySaved={event.tracked} variant="full" />
        </div>
      </div>
      <Link
        href={href}
        className="event-card-cover relative block aspect-[16/9] sm:order-first"
        tabIndex={-1}
        aria-hidden="true"
      >
        <div className="event-card-print">
          <EventCover
            poster
            src={event.imageUrl}
            title={event.title}
            category={event.category?.[0]}
            className="w-full h-full"
            date={event.startDateTime}
          />
        </div>
      </Link>
    </CardTilt>
  );
}
