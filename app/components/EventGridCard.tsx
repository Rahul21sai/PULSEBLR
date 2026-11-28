'use client';
import Link from 'next/link';

import { FeedEvent } from '@/lib/event-types';
import { timeIST, dayLabelIST, isHappeningNow } from '@/lib/format';
import EventCover from './EventCover';
import SaveButton from './SaveButton';
// Imported from the list row rather than copied or given its own file: which facts a card may state
// is ONE decision, and two copies of it would drift the way the two copies of the `>= 70 ? 3`
// threshold already had. It is also what keeps the view toggle honest — grid changes the SHAPE of
// the list, never what it tells you.
import { EventFactsLine } from './EventRow';
import { TIME_TBA, startTimeKnown } from '@/lib/events/time-known';

/**
 * Image-forward card for grid view, the Spotlight and the curated shelf.
 *
 * Grid view exists for a different task than the list: browsing by vibe rather than scheduling. So
 * here the cover leads at 16:9 and the date moves into the card, since there is no clock gutter to
 * carry it. **This is where the covers live now** — the list row dropped its 76px thumbnail, so the
 * one element this design system allows to carry colour gets a full-width box instead of a stamp.
 *
 * ─── FOUR THINGS CAME OFF THIS CARD, AND NONE OF THEM WAS TASTE ─────────────────────────────────
 *
 * 1. **`card-shadow` AND THE 16px RADIUS.** `--lift-1` is `none`, so the class already composited
 *    to nothing and the card was a white rectangle on paper with no defined edge — which is exactly
 *    the complaint the old elevation system was replaced over. `--r-flat` is the rule for a
 *    container, and a hairline is what separates: this is a `rule-b`, and its own cover is its top
 *    edge. The touchable elements on it (the title link, Save) keep `--r-touch`, so radius means
 *    one thing here instead of two.
 * 2. **THE `.meter`.** Three bars from `connectionScore`, on a card in a grid whose ORDER is that
 *    same score. See `EventRow`'s header: the score may never be drawn as a bar, and nothing
 *    replaces it.
 * 3. **THE 3px CATEGORY SPINE** under the cover. It was doing the job of a rule in a colour from
 *    outside the nine, on the seam where this design system's answer is a hairline. The category
 *    signal survives where it carries information rather than decoration: `EventCover` tints a
 *    coverless tile with it, and 29% of the corpus is coverless.
 * 4. **THE PILL ROW.** `EventPills` is deleted, not merely dropped — see `EventFactsLine`, which
 *    replaces it on both card shapes and states in prose what five capsules said in chips,
 *    including the price rule that had a `Free` pill on 88.5% of rows.
 */
export default function EventGridCard({ event }: { event: FeedEvent }) {
  const primaryCategory = event.category?.[0];
  const href = `/events/${event._id}`;
  const live = isHappeningNow(event.startDateTime, event.endDateTime);

  return (
    <article className="group flex h-full flex-col rule-b">
      {/* aria-hidden as well as tabIndex={-1}: duplicates the title link and wraps a decorative
          cover, so it has no accessible name. Already unfocusable, so hiding it is safe.
          The 16:9 box reserves the image's space, so a grid does not reflow as covers land. */}
      <Link
        href={href}
        className="event-card-cover relative block aspect-[16/9] overflow-hidden"
        tabIndex={-1}
        aria-hidden="true"
      >
        <EventCover
          src={event.imageUrl}
          title={event.title}
          category={primaryCategory}
          className="w-full h-full"
          /* No clock gutter here, so a coverless tile becomes the date at poster scale — the
             strongest typographic moment in the feed, and the only colour it uses is the category
             tint the deleted pill used to shout. */
          date={event.startDateTime}
        />
      </Link>

      <div className="event-card-body flex flex-1 flex-col gap-2 pt-3 pb-4">
        <time dateTime={event.startDateTime} className={`ty-meta font-semibold ${live ? 'text-[var(--live)]' : 'text-[var(--ink-2)]'}`}>
          {live ? 'Happening now' : startTimeKnown(event)
            ? `${dayLabelIST(event.startDateTime)} at ${timeIST(event.startDateTime)}`
            : `${dayLabelIST(event.startDateTime)} · ${TIME_TBA}`}
        </time>
        <h3 className="ty-row-title text-[var(--ink)]">
          <Link href={href} className="line-clamp-2 hover:text-[var(--accent)] hover:underline">
            {event.title}
          </Link>
        </h3>
        <div className="mt-auto flex items-end justify-between gap-3 pt-1">
          <EventFactsLine event={event} />
          <SaveButton eventId={event._id} initiallySaved={event.tracked} />
        </div>
      </div>
    </article>
  );
}
