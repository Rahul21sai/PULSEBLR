'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import EventCover from '@/app/components/EventCover';
import { dayHeading, dayKeyIST, locationLabel, shortDateIST, timeIST } from '@/lib/format';
import { TIME_TBA } from '@/lib/events/time-known';
import type { AgendaRow } from '@/lib/tracker/agenda';
import styles from '../TrackerPlanning.module.css';
import { statusLabel } from '../status';

function agendaTime({ event, live }: AgendaRow, today: Date): string {
  const start = event.startDateTime;
  const end = event.endDateTime;
  if (live && end) {
    const endDay = dayKeyIST(end) === dayKeyIST(today) ? '' : shortDateIST(end) + ', ';
    return `Happening now · Until ${endDay}${timeIST(end)} IST`;
  }
  if (event.timeTba && end && dayKeyIST(start) < dayKeyIST(today)) {
    return `Through ${shortDateIST(end)} · ${TIME_TBA}`;
  }
  const time = event.timeTba ? TIME_TBA : timeIST(start) + ' IST';
  return `${dayHeading(start, today)} · ${time}`;
}

function AgendaEvents({ rows, today }: { rows: AgendaRow[]; today: Date }) {
  return (
    <ul className={styles.agendaRows}>
      {rows.map(row => (
        <li key={row.event._id}>
          <Link href={`/events/${row.event._id}`} className={styles.eventLink}>
            <EventCover
              src={row.event.imageUrl}
              title={row.event.title}
              category={row.event.category?.[0]}
              date={row.event.startDateTime}
              className={styles.agendaCover}
            />
            <div className={styles.eventInfo}>
              <div className={styles.when} data-live={row.live || undefined}>{agendaTime(row, today)}</div>
              <h3 className="ty-row-title">{row.event.title}</h3>
              <p className={styles.place}>{locationLabel(row.event)} <span>· {statusLabel(row.status, row.bookmarked)}</span></p>
            </div>
            <span aria-hidden="true" className={`material-symbols-outlined ${styles.arrow}`}>arrow_forward</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

const compactQuery = '(max-width: 899px)';
const isCompact = () => window.matchMedia(compactQuery).matches;

function listenForSize(change: () => void) {
  const media = window.matchMedia(compactQuery);
  media.addEventListener('change', change);
  return () => media.removeEventListener('change', change);
}

export default function TrackerAgenda({ rows, now }: { rows: AgendaRow[]; now: number }) {
  const visible = useSyncExternalStore(listenForSize, isCompact, () => false) ? 1 : 3;
  if (!rows.length) return null;
  const today = new Date(now);
  const firstDay = dayKeyIST(rows[0].event.startDateTime);
  const remaining = rows.length - visible;
  return (
    <section aria-labelledby="tracker-agenda-title" className={styles.agenda}>
      <div className={styles.agendaHeading}>
        <h2 id="tracker-agenda-title">Next on your agenda</h2>
        <Link href={`/calendar?date=${firstDay}&mine=true`} className={styles.calendarLink}>
          <span aria-hidden="true" className="material-symbols-outlined">calendar_month</span>
          View in Calendar
        </Link>
      </div>
      <AgendaEvents rows={rows.slice(0, visible)} today={today} />
      {remaining > 0 && (
        <details className={styles.more}>
          <summary>{remaining} more upcoming {remaining === 1 ? 'event' : 'events'}</summary>
          <AgendaEvents rows={rows.slice(visible)} today={today} />
        </details>
      )}
    </section>
  );
}
