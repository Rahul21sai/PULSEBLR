'use client';

import CalendarFeedControls from '../components/CalendarFeedControls';

export default function CalendarFeedSection({ ownerId }: { ownerId: string }) {
  return (
    <section id="calendar-feed" className="rounded-[var(--r-flat)] border border-[var(--rule)] p-5">
      <h2 className="mb-2 text-[16px] font-bold text-[var(--ink)]">Calendar subscription</h2>
      <CalendarFeedControls key={ownerId} ownerId={ownerId} />
    </section>
  );
}
