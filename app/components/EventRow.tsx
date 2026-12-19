'use client';
import type React from 'react';
import Link from 'next/link';

import { FeedEvent } from '@/lib/event-types';
import {
  timeIST,
  shortDateIST,
  dayKeyIST,
  istDaysSpanned,
  locationLabel,
  priceLabel,
  isHappeningNow,
} from '@/lib/format';
import EventCover from './EventCover';
import SaveButton from './SaveButton';
import styles from './EventRow.module.css';
import { venuePending } from '@/lib/events/directions';
import { registrationStatus } from '@/lib/events/registration';
import { displayOrganizer } from '@/lib/events/organizer-display';
import { TIME_TBA, startTimeKnown } from '@/lib/events/time-known';

/** A schedule row with a compact poster, an independent Save action, and an optional series disclosure. */
export default function EventRow({
  event,
  showDate = false,
  footer,
}: {
  event: FeedEvent;
  /**
   * Render the DATE above the time in the gutter.
   *
   * Off by default, because in the day-grouped feed the section heading already says which day it
   * is and repeating it on every row is noise.
   *
   * It must be ON for any ungrouped list — the ranked sorts, which are the DEFAULT view. Those
   * deliberately have no day headings (grouping a ranked list by day would re-sort it
   * chronologically and discard the ranking), and without this the gutter showed "18:30 / 21:30"
   * with the date appearing nowhere on the row at all. Verified at 375px: a reader could not tell
   * whether the top event was tonight or in three weeks.
   */
  showDate?: boolean;
  /**
   * Extra content INSIDE the row, under the title column — e.g. a recurring series' "+3 more
   * dates". Inside the article so it sits above the row's bottom rule and reads as part of this
   * event, and indented by the gutter + gap so it lines up with the title, not the clock.
   */
  footer?: React.ReactNode;
}) {
  // A date-only source's midnight-UTC start is an invented 05:30 — see `lib/events/time-known.ts`.
  const timeKnown = startTimeKnown(event);
  const live = timeKnown && isHappeningNow(event.startDateTime, event.endDateTime);
  const href = `/events/${event._id}`;
  const end = event.endDateTime && Date.parse(event.endDateTime) > Date.parse(event.startDateTime)
    ? event.endDateTime
    : undefined;
  const spanDays = end ? istDaysSpanned(event.startDateTime, end) : 0;

  return (
    <article className={`discovery-row rule-b ${styles.row}`}>
      <div className={`discovery-row-clock ty-meta ${styles.clock}`}>
        {showDate && (
          <time className="discovery-row-date block whitespace-nowrap" dateTime={dayKeyIST(event.startDateTime)}>
            {shortDateIST(event.startDateTime)}
          </time>
        )}
        <span
          className={`block font-semibold ${live ? 'text-[var(--live)]' : 'text-[var(--ink)]'}`}
        >
          {timeKnown ? (
            <span className="whitespace-nowrap">
              {timeIST(event.startDateTime)} <abbr title="India Standard Time" className="text-[10px] no-underline">IST</abbr>
            </span>
          ) : TIME_TBA}
        </span>
        {end && (spanDays > 0 || timeKnown) && (
          <span
            className={styles.end}
            title={
              spanDays > 0
                ? `Runs until ${shortDateIST(end)}`
                : `Ends ${timeIST(end)}`
            }
          >
            {spanDays > 0 ? `+${spanDays}d` : (
              <>
                <span className="sr-only">Ends </span>
                <span aria-hidden="true" className={styles.separator}>– </span>
                {timeIST(end)}
              </>
            )}
          </span>
        )}
      </div>

      <Link href={href} className={styles.art} aria-hidden="true" tabIndex={-1}>
        <EventCover
          src={event.imageUrl}
          thumbnail
          title={event.title}
          category={event.category?.[0]}
          className="h-full w-full"
          monogramSize="text-base"
        />
      </Link>

      <div className={styles.details}>
        <h3 className="ty-row-title text-[var(--ink)]">
          <Link href={href} className="block break-words hover:text-[var(--accent)] transition-colors sm:line-clamp-2">
            {event.title}
          </Link>
        </h3>
        <EventFactsLine event={event} showVenue className="mt-[var(--s-1)]" />
      </div>

      <div className={styles.save}>
        <SaveButton eventId={event._id} initiallySaved={event.tracked} />
      </div>
      {footer && <div className={styles.footer}>{footer}</div>}
    </article>
  );
}

/** Shared by the schedule and poster views so locality, price and availability agree. */
export function EventFactsLine({ event, className = '', showVenue = false, icons = false }: {
  event: FeedEvent;
  className?: string;
  showVenue?: boolean;
  icons?: boolean;
}) {
  const area = event.area && event.area !== 'Other' ? event.area : null;
  let place = event.format === 'online' ? 'Online' : (area ?? locationLabel({ ...event, area: undefined }));
  if ((showVenue || event.tier === 'flagship') && event.format !== 'online') {
    place = !venuePending(event) && event.venue
      ? locationLabel({ ...event, area })
      : ['Venue TBA', area].filter(Boolean).join(' · ');
  }
  const availability = registrationStatus(event);
  const details: string[] = [];
  if (event.tier === 'flagship') details.push('Flagship');
  if (event.tier === 'community') details.push('Community');
  if (event.organizer) details.push(displayOrganizer(event.organizer));
  if (event.format === 'hybrid') details.push('Hybrid');
  if (typeof event.attendeeCount === 'number' && event.attendeeCount > 0) {
    details.push(`${event.attendeeCount} going`);
  }
  if (event.source === 'manual') details.push('Added by hand');

  return (
    <div className={`ty-meta min-w-0 break-words ${styles.facts} ${className}`}>
      <p>
        {icons && <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
          {event.format === 'online'
            ? <path d="M3 6h12v12H3zM15 10l6-4v12l-6-4" />
            : <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="3" /></>}
        </svg>}
        {place} · {priceLabel(event)}
        {availability && <> · <strong className="text-[var(--live)]">{availability}</strong></>}
      </p>
      {details.length > 0 && <p className="mt-0.5 line-clamp-2">
        {icons && <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <circle cx="9" cy="8" r="3.5" />
          <path d="M2 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 4 5v1" />
        </svg>}
        {details.join(' · ')}
      </p>}
    </div>
  );
}
