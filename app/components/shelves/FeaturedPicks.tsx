'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { FeedEvent } from '@/lib/event-types';
import Link from 'next/link';
import { dayKeyIST, dayLabelIST, isHappeningNow, timeIST } from '@/lib/format';
import { startTimeKnown, TIME_TBA } from '@/lib/events/time-known';
import { EventFactsLine } from '../EventRow';
import FeaturePoster from '../FeaturePoster';
import SaveButton from '../SaveButton';
import { ButtonLink } from '../ui';

function Spotlight({ event, heading }: { event: FeedEvent; heading: string }) {
  const href = '/events/' + event._id;
  const timed = startTimeKnown(event);
  const live = timed && isHappeningNow(event.startDateTime, event.endDateTime);
  return (
    <article className="spotlight">
      <Link className="spotlight-art" href={href} aria-hidden="true" tabIndex={-1}>
        <FeaturePoster title={event.title} date={event.startDateTime} imageUrl={event.imageUrl} />
      </Link>
      <div className="spotlight-info">
        <p className="spotlight-label">{live ? 'Happening now' : heading}</p>
        <h2><Link href={href}>{event.title}</Link></h2>
        <time dateTime={timed ? event.startDateTime : dayKeyIST(event.startDateTime)}>
          {dayLabelIST(event.startDateTime)} · {timed ? timeIST(event.startDateTime) + ' IST' : TIME_TBA}
        </time>
        <EventFactsLine event={event} showVenue />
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

  function move(direction: number) {
    const el = rail.current;
    if (!el) return;
    el.scrollTo({
      left: (current + direction) * el.clientWidth,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }

  return (
    <section className="discovery-picks" aria-label={title}>
      <div ref={rail} id="featured-events" className="spotlight-rail">
        {events.map(event => <Spotlight key={event._id} event={event} heading={title} />)}
      </div>
      <div className="spotlight-footer">
        {children}
        {events.length > 1 && (
          <div className="spotlight-controls">
            <button type="button" aria-label="Previous featured event" aria-controls="featured-events"
              disabled={current === 0} onClick={() => move(-1)}>
              <span aria-hidden="true">←</span>
            </button>
            <span className="tnum" aria-live="polite">{current + 1} / {events.length}</span>
            <button type="button" aria-label="Next featured event" aria-controls="featured-events"
              disabled={current >= events.length - 1} onClick={() => move(1)}>
              <span aria-hidden="true">→</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
