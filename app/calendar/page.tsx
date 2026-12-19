'use client';

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import CalendarSyncButton from '@/app/components/CalendarSyncButton';
import EventCover from '@/app/components/EventCover';
import { DesktopNav, MobileBottomNav, MobileHeader } from '@/app/components/NavBar';
import SaveButton from '@/app/components/SaveButton';
import { TRACKER_REMOVED_EVENT, TRACKER_SAVED_EVENT } from '@/app/components/TrackerSaveNotice';
import type { FeedEvent } from '@/lib/event-types';
import { dayKeyIST, fullDateIST, IST, locationLabel, priceLabel, shortDateIST, timeIST, todayKeyIST } from '@/lib/format';
import { registrationStatus } from '@/lib/events/registration';
import { startTimeKnown, TIME_TBA } from '@/lib/events/time-known';
import styles from './Calendar.module.css';

const DAY_LIMIT = 100;
const FIRST_DAY = '2000-01-01';
const LAST_DAY = '2100-12-31';
const monthName = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: IST });
const dayName = new Intl.DateTimeFormat('en-IN', { weekday: 'long', month: 'long', day: 'numeric', timeZone: IST });
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const midday = (key: string) => new Date(`${key}T12:00:00+05:30`);
const eventCount = (n: number) => `${n} event${n === 1 ? '' : 's'}`;

// The API buckets by IST. Keep date identities as strings and use UTC only for calendar arithmetic.
function selectedDate() {
  const key = new URLSearchParams(window.location.search).get('date');
  if (key && /^\d{4}-\d\d-\d\d$/.test(key) && key >= FIRST_DAY && key <= LAST_DAY) {
    const parsed = new Date(`${key}T00:00:00Z`);
    if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === key) return key;
  }
  return todayKeyIST();
}

function listenForDate(change: () => void) {
  window.addEventListener('popstate', change);
  window.addEventListener('pulseblr:calendar-day', change);
  return () => {
    window.removeEventListener('popstate', change);
    window.removeEventListener('pulseblr:calendar-day', change);
  };
}

function personalCalendar() {
  return new URLSearchParams(window.location.search).get('mine') === 'true';
}

function selectDate(key: string, mine = personalCalendar()) {
  if (key < FIRST_DAY || key > LAST_DAY) return;
  const url = new URL(window.location.href);
  url.searchParams.set('date', key);
  if (mine) url.searchParams.set('mine', 'true');
  else url.searchParams.delete('mine');
  window.history.replaceState(null, '', url);
  window.dispatchEvent(new Event('pulseblr:calendar-day'));
}

function shiftDay(key: string, delta: number) {
  const date = new Date(`${key}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

function pageMonth(delta: number) {
  const date = new Date(`${selectedDate().slice(0, 7)}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + delta);
  const first = date.toISOString().slice(0, 10);
  const today = todayKeyIST();
  selectDate(first.slice(0, 7) === today.slice(0, 7) ? today : first);
}

type MonthCounts = { days: Record<string, number>; total: number };
type DayAgenda = { events: FeedEvent[]; pagination: { total: number } };

// Key responses to both the request and viewer. A late result must never paint another day or account.
function useCalendarData<T>(url: string, viewer: string | undefined, revision: number) {
  const [attempt, retry] = useState(0);
  const key = JSON.stringify([url, viewer, attempt, revision]);
  const [result, setResult] = useState<{ key: string; data?: T; failed?: boolean }>();
  useEffect(() => {
    if (viewer === undefined) return;
    const request = new AbortController();
    async function load() {
      try {
        const response = await fetch(url, { signal: request.signal, cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data: T = await response.json();
        if (!request.signal.aborted) setResult({ key, data });
      } catch {
        if (!request.signal.aborted) setResult({ key, failed: true });
      }
    }
    void load();
    return () => request.abort();
  }, [key, url, viewer]);
  return { data: result?.key === key ? result.data : undefined,
    failed: result?.key === key && !!result.failed, retry: () => retry(n => n + 1) };
}

function Icon({ name }: { name: string }) {
  return <span aria-hidden="true" className="material-symbols-outlined">{name}</span>;
}

function ErrorMessage({ message, retry }: { message: string; retry: () => void }) {
  return <div className={styles.feedback} role="status"><p>{message}</p>
    <button type="button" className={styles.textButton} onClick={retry}>Try again</button></div>;
}

function AgendaEvent({ event, date }: { event: FeedEvent; date: string }) {
  const startedEarlier = dayKeyIST(event.startDateTime) < date;
  const time = startedEarlier ? `Since ${shortDateIST(event.startDateTime)}`
    : startTimeKnown(event) ? timeIST(event.startDateTime) : TIME_TBA;
  const details = [locationLabel(event), priceLabel(event),
    registrationStatus(event), event.hasFood === 'yes' ? 'Food included' : ''].filter(Boolean).join(' · ');
  return <li className={styles.event}>
    <Link className={styles.eventLink} href={`/events/${event._id}`}>
      <span className={styles.art} aria-hidden="true">
        <EventCover thumbnail src={event.imageUrl} title={event.title} category={event.category?.[0]} className="h-full w-full" monogramSize="text-base" />
      </span>
      <span className={styles.eventText}>
        <span className={styles.eventTime}>{time}</span>
        <span className={styles.eventTitle}>{event.title}</span>
        {event.organizer && <span className={styles.host}>{event.organizer}</span>}
        {details && <span className={styles.details}>{details}</span>}
      </span>
    </Link>
    <SaveButton eventId={event._id} initiallySaved={event.tracked} />
  </li>;
}

function CalendarWorkspace({ date, mine }: { date: string; mine: boolean }) {
  const { data: session, status } = useSession();
  const viewer = status === 'authenticated' ? session?.user?.id : undefined;
  const [revision, refresh] = useState(0);
  useEffect(() => {
    if (!mine || !viewer) return;
    function onChange(event: Event) {
      if ((event as CustomEvent).detail?.owner === viewer) refresh(value => value + 1);
    }
    window.addEventListener(TRACKER_SAVED_EVENT, onChange);
    window.addEventListener(TRACKER_REMOVED_EVENT, onChange);
    return () => {
      window.removeEventListener(TRACKER_SAVED_EVENT, onChange);
      window.removeEventListener(TRACKER_REMOVED_EVENT, onChange);
    };
  }, [mine, viewer]);
  const today = todayKeyIST();
  const month = date.slice(0, 7);
  const monthStart = new Date(`${month}-01T00:00:00Z`);
  const monthEnd = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0));
  const scope = mine ? '&mine=true' : '';
  const monthResult = useCalendarData<MonthCounts>(`/api/events/calendar?month=${month}&techOnly=true${scope}`, viewer, revision);
  const params = new URLSearchParams({
    from: new Date(`${date}T00:00:00.000+05:30`).toISOString(),
    to: new Date(`${date}T23:59:59.999+05:30`).toISOString(),
    limit: String(DAY_LIMIT), includePast: 'true', includeOngoing: 'false', spanning: 'true',
    techOnly: 'true', sort: 'soonest',
  });
  const day = useCalendarData<DayAgenda>(`/api/events?${params}${scope}`, viewer, revision);
  const monthCounts = monthResult.data;
  const activeDates = Object.entries(monthCounts?.days ?? {}).filter(([, count]) => count > 0).map(([key]) => key).sort();
  const nextActive = activeDates.find(key => key > date);
  const priorActive = activeDates.filter(key => key < date).pop();
  const nearbyDate = nextActive ?? priorActive;
  const total = day.data?.pagination?.total ?? day.data?.events.length;
  const grid = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef('');
  useEffect(() => {
    if (pendingFocus.current === date) {
      grid.current?.querySelector<HTMLButtonElement>(`[data-day="${date}"]`)?.focus({ preventScroll: true });
      pendingFocus.current = '';
    }
  }, [date]);

  function onGridKey(event: KeyboardEvent<HTMLButtonElement>, key: string) {
    const weekday = new Date(`${key}T00:00:00Z`).getUTCDay();
    const moves: Record<string, number> = {
      ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday,
    };
    if (!(event.key in moves) || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const target = shiftDay(key, moves[event.key]);
    if (target < FIRST_DAY || target > LAST_DAY || target === key) return;
    pendingFocus.current = target;
    selectDate(target);
  }

  return <div className={styles.columns}>
    <section className={styles.month} aria-labelledby="calendar-month">
      <div className={styles.monthHeader}>
        <h2 id="calendar-month">{monthName.format(midday(date))}</h2>
        <div className={styles.monthControls}>
          <button type="button" aria-label="Previous month" disabled={month === FIRST_DAY.slice(0, 7)} onClick={() => pageMonth(-1)}><Icon name="chevron_left" /></button>
          <button type="button" onClick={() => selectDate(todayKeyIST())}>Today</button>
          <button type="button" aria-label="Next month" disabled={month === LAST_DAY.slice(0, 7)} onClick={() => pageMonth(1)}><Icon name="chevron_right" /></button>
        </div>
      </div>
      <div className={styles.week} aria-hidden="true">{weekdays.map(name => <span key={name}>{name}</span>)}</div>
      <div className={styles.grid} ref={grid} role="group" aria-label="Choose a Bengaluru date" aria-describedby="calendar-keys">
        {Array.from({ length: monthStart.getUTCDay() }, (_, i) => <span aria-hidden="true" key={`pad-${i}`} />)}
        {Array.from({ length: monthEnd.getUTCDate() }, (_, i) => {
          const key = `${month}-${String(i + 1).padStart(2, '0')}`;
          const count = monthCounts?.days[key] ?? 0;
          return <button type="button" key={key} data-day={key} data-active={count > 0 || undefined}
            aria-pressed={key === date} aria-current={key === today ? 'date' : undefined}
            aria-label={`${fullDateIST(midday(key))}${monthCounts ? `, ${eventCount(count)}` : ''}`}
            tabIndex={key === date ? 0 : -1} onKeyDown={e => onGridKey(e, key)} onClick={() => selectDate(key)}>
            <span>{i + 1}</span>{count > 0 && <span aria-hidden="true" className={styles.count}>{count}</span>}
          </button>;
        })}
      </div>
      <p className="sr-only" id="calendar-keys">Use arrow keys to move by day or week. Home and End move to the edges of the week.</p>
      <div className={styles.monthFooter}>
        {monthResult.failed ? <ErrorMessage message="Could not load month totals." retry={monthResult.retry} /> :
          <p aria-live="polite">{monthCounts ? `${eventCount(monthCounts.total)} this month` : 'Loading month totals…'}</p>}
        <a href="#day-agenda" className={styles.agendaJump}>Day agenda <Icon name="expand_more" /></a>
      </div>
    </section>
    <section id="day-agenda" tabIndex={-1} className={styles.agenda} aria-labelledby="calendar-day">
      <div className={styles.dayHeader}>
        <div>
          <h2 id="calendar-day">{dayName.format(midday(date))}</h2>
          <p className={styles.daySummary} aria-live="polite">
            {total !== undefined ? `${eventCount(total)} · ` : ''}Bengaluru time (IST)
          </p>
        </div>
        <div className={styles.monthControls}>
          <button type="button" aria-label="Previous day" disabled={date === FIRST_DAY} onClick={() => selectDate(shiftDay(date, -1))}><Icon name="chevron_left" /></button>
          <button type="button" aria-label="Next day" disabled={date === LAST_DAY} onClick={() => selectDate(shiftDay(date, 1))}><Icon name="chevron_right" /></button>
        </div>
      </div>
      {day.failed ? <ErrorMessage message="Could not load events for this day." retry={day.retry} /> :
        !day.data ? <p className={styles.feedback} role="status">Loading events…</p> :
        day.data.events.length ? <>
          <ul className={styles.events}>{day.data.events.map(event => <AgendaEvent key={event._id} event={event} date={date} />)}</ul>
          {total !== undefined && total > day.data.events.length && <p className={styles.feedback}>Showing the first {day.data.events.length} of {total} events.</p>}
        </> : <div className={styles.empty}>
          <Icon name="event_available" /><p>{mine ? 'No plans in Tracker for this day.' : 'No events listed for this day.'}</p>
          {nearbyDate ? <button type="button" className={styles.textButton} onClick={() => selectDate(nearbyDate)}>
            See events on {shortDateIST(midday(nearbyDate))} <Icon name="arrow_forward" />
          </button> : mine ? <button type="button" className={styles.textButton} onClick={() => selectDate(date, false)}>
            Browse all events on this day <Icon name="arrow_forward" />
          </button> : <Link className={styles.textButton} href="/">Browse events <Icon name="arrow_forward" /></Link>}
        </div>}
    </section>
  </div>;
}

export default function CalendarPage() {
  // A static web or Android shell may be delivered days after its build. Resolve Today in the browser.
  const date = useSyncExternalStore(listenForDate, selectedDate, () => '');
  const mine = useSyncExternalStore(listenForDate, personalCalendar, () => false);
  return <div className={styles.page} data-pulseblr-route="calendar">
    <DesktopNav /><MobileHeader title="Calendar" />
    <main className={styles.main}>
      <div className={styles.pageHeader}>
        <h1>Calendar</h1>
        <CalendarSyncButton returnTo={date ? `/calendar?date=${date}${mine ? '&mine=true' : ''}` : '/calendar'} />
      </div>
      <div className={styles.toolbar}>
        <div className={styles.scope} role="group" aria-label="Events in calendar">
          <button type="button" aria-pressed={!mine} onClick={() => selectDate(date, false)}>All events</button>
          <button type="button" aria-pressed={mine} onClick={() => selectDate(date, true)}>My events</button>
        </div>
        <Link href="/tracker">Open Tracker <Icon name="arrow_forward" /></Link>
      </div>
      {date ? <CalendarWorkspace date={date} mine={mine} /> : <p className={styles.feedback} role="status">Loading calendar…</p>}
    </main>
    <MobileBottomNav />
  </div>;
}
