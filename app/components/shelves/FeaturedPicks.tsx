'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { FeedEvent } from '@/lib/event-types';
import EventGridCard from '../EventGridCard';

export default function FeaturedPicks({ events, title, children }: {
  events: FeedEvent[];
  title: string;
  children: ReactNode;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [ends, setEnds] = useState({ start: true, end: true });

  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    function measure() {
      if (!el) return;
      const start = el.scrollLeft < 2;
      const end = el.scrollWidth - el.clientWidth - el.scrollLeft < 2;
      setEnds(previous => previous.start === start && previous.end === end ? previous : { start, end });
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
    el.scrollBy({
      left: direction * el.clientWidth,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }

  return (
    <section className="feed-picks discovery-picks" aria-labelledby="feed-picks-heading">
      <div className="discovery-picks-heading">
        <h2 id="feed-picks-heading">{title}</h2>
        {events.length > 1 && (
          <div className="discovery-picks-controls">
            <button type="button" aria-label="Previous featured event" aria-controls="featured-events" disabled={ends.start} onClick={() => move(-1)}>
              <span aria-hidden="true">←</span>
            </button>
            <button type="button" aria-label="Next featured event" aria-controls="featured-events" disabled={ends.end} onClick={() => move(1)}>
              <span aria-hidden="true">→</span>
            </button>
          </div>
        )}
      </div>
      <div ref={rail} id="featured-events" className="feed-picks-grid">
        {events.map(event => <EventGridCard key={event._id} event={event} />)}
      </div>
      {children}
    </section>
  );
}
