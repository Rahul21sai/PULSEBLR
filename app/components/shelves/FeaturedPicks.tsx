'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { FeedEvent } from '@/lib/event-types';
import Link from 'next/link';
import { dayKeyIST, dayLabelIST, isHappeningNow, shortDateIST, timeIST } from '@/lib/format';
import { startTimeKnown, TIME_TBA } from '@/lib/events/time-known';
import { EventFactsLine } from '../EventRow';
import FeaturePoster from '../FeaturePoster';
import CardTilt from '../cards/CardTilt';
import SaveButton from '../SaveButton';
import { ButtonLink } from '../ui';

function Spotlight({ event, heading }: { event: FeedEvent; heading: string }) {
  const href = '/events/' + event._id;
  const timed = startTimeKnown(event);
  const live = timed && isHappeningNow(event.startDateTime, event.endDateTime);
  return (
    <article className="spotlight">
      <Link className="spotlight-art" href={href} aria-hidden="true" tabIndex={-1}>
        <FeaturePoster embedded title={event.title} date={event.startDateTime} imageUrl={event.imageUrl} />
      </Link>
      <div className="spotlight-info">
        <div className="spotlight-label">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <path d="M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4Z" strokeLinejoin="round" />
            <path d="M15 5v14" strokeDasharray="2 2" />
          </svg>
          {live ? 'Happening now' : heading}
          {event.category?.[0] && <span className="spotlight-topic">{event.category[0]}</span>}
        </div>
        <h2><Link href={href}>{event.title}</Link></h2>
        <time dateTime={timed ? event.startDateTime : dayKeyIST(event.startDateTime)}>
          <span aria-hidden="true" className="material-symbols-outlined">calendar_today</span>
          {dayLabelIST(event.startDateTime)} · {timed ? timeIST(event.startDateTime) + ' IST' : TIME_TBA}
        </time>
        <EventFactsLine event={event} showVenue icons />
        <div className="spotlight-actions">
          <ButtonLink href={href}>View event</ButtonLink>
          <SaveButton eventId={event._id} initiallySaved={event.tracked} variant="full" />
        </div>
      </div>
    </article>
  );
}

export default function FeaturedPicks({ events, title, children }: {
  events: FeedEvent[];
  title: string;
  children?: ReactNode;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    function measure() {
      if (!el) return;
      if (el.clientWidth) setCurrent(Math.round(el.scrollLeft / el.clientWidth));
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener('scroll', measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', measure);
    };
  }, [events.length]);

  function goTo(index: number) {
    const el = rail.current;
    if (!el) return;
    el.scrollTo({
      left: index * el.clientWidth,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }

  return (
    <section className="discovery-picks" aria-label={title}>
      {/* Tilt outside the snap container so its scroll width and target positions stay fixed. */}
      <CardTilt className="spotlight-ticket">
        <div ref={rail} id="featured-events" className="spotlight-rail">
          {events.map(event => <Spotlight key={event._id} event={event} heading={title} />)}
        </div>
      </CardTilt>
      <div className="spotlight-footer">
        {events.length > 1 && (
          <div className="spotlight-index" role="group" aria-label="Choose a featured event">
            {events.map((event, index) => (
              <button type="button" key={event._id} onClick={() => goTo(index)}
                aria-label={shortDateIST(event.startDateTime) + ' · ' + event.title}
                aria-pressed={current === index} aria-controls="featured-events">
                <span className="tnum">{shortDateIST(event.startDateTime)}</span>
                <span>{event.title}</span>
              </button>
            ))}
          </div>
        )}
        {events.length > 1 && (
          <div className="spotlight-controls">
            <button type="button" aria-label="Previous featured event" aria-controls="featured-events"
              disabled={current === 0} onClick={() => goTo(current - 1)}>
              <span aria-hidden="true">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 12H4m7-7-7 7 7 7" />
                </svg>
              </span>
            </button>
            <span className="tnum" aria-live="polite">{current + 1} / {events.length}</span>
            <button type="button" aria-label="Next featured event" aria-controls="featured-events"
              disabled={current >= events.length - 1} onClick={() => goTo(current + 1)}>
              <span aria-hidden="true">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 12h16M13 5l7 7-7 7" />
                </svg>
              </span>
            </button>
          </div>
        )}
      </div>
      {children}
    </section>
  );
}
