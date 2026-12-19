import Link from 'next/link';
import type { Metadata } from 'next';

import '../discovery.css';
import AppShell from '../components/AppShell';
import { MemberLink } from '../components/PublicNav';
import { Card, PageHeader, Stat } from '../components/ui';
import EventGridCard from '../components/EventGridCard';
import { getCurrentUserId } from '@/lib/auth-helpers';
import { loginHref } from '@/lib/auth-callback-url';
import { toPreviewEvents } from '@/lib/guest-preview/events';
import { GUEST_PREVIEW_LIMIT } from '@/lib/guest-preview/limits';
import ViewerEventRows from '../topics/ViewerEventRows';
import RetryButton from './RetryButton';
import { getPublicDigestWeek, type PublicDigestWeek } from '@/lib/notifications/digest';
import { WEEKLY_WINDOW_DAYS } from '@/lib/notifications/digest-schedule';
import { shortDateIST } from '@/lib/format';
import { absoluteUrl, canonicalOrigin } from '@/lib/canonical-origin';

// The weekly pool is public-only. A session unlocks the longer list and saved state.
export const dynamic = 'force-dynamic';

/** How many ranked events the page lists. The counts above them describe the whole window. */
const LIST_LIMIT = 12;

const TITLE = 'This week in Bengaluru tech';
const DESCRIPTION =
  'The Bengaluru engineering events worth your time over the next seven days — meetups, ' +
  'conferences, hackathons and workshops, ranked by how likely you are to leave having met ' +
  'someone useful.';

export const metadata: Metadata = {
  metadataBase: new URL(canonicalOrigin()),
  title: `${TITLE} · PulseBLR`,
  description: DESCRIPTION,
  alternates: { canonical: absoluteUrl('/digest') },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: absoluteUrl('/digest'),
    siteName: 'PulseBLR',
    type: 'website',
    locale: 'en_IN',
  },
};

export default async function DigestPage() {
  const member = Boolean(await getCurrentUserId());
  let week: PublicDigestWeek | null = null;
  let failed = false;

  try {
    week = await getPublicDigestWeek({ limit: member ? LIST_LIMIT : GUEST_PREVIEW_LIMIT });
    if (!member) week = { ...week, events: toPreviewEvents(week.events) };
  } catch (error) {
    // Logged, never rendered. The message can name a model and a schema path — the same reason the
    // API routes in this app stopped returning `details: err.message`.
    console.error('Failed to build the public digest week:', error);
    failed = true;
  }

  return (
    <AppShell title="This week">
      {/*
        THE BOTTOM NAV WAS COVERING THE LAST ROWS OF THE LIST, and only a hit test found it.

        `pb-10` is 40px against a mobile bottom nav measured at 62px, so on a 390x844 viewport the
        centre of a real event link sat UNDER the nav: `document.elementFromPoint()` at that point
        returned the nav's own label, not the link. Nothing about the geometry looked wrong — the
        element reported itself fully on screen — which is exactly why occlusion has to be hit-tested
        rather than computed from a bounding box.

        `--bottomnav-h` exists in globals.css for this, and already folds in
        `env(safe-area-inset-bottom)`, so it is correct on a notched phone too. `md:pb-10` restores the
        original spacing at the width where the nav is `md:hidden` and there is nothing to clear.
      */}
      <div className="max-w-[1100px] mx-auto px-4 md:px-8 pt-4 md:pt-6 pb-[calc(var(--bottomnav-h)+var(--s-6))] md:pb-10">
        <PageHeader
          eyebrow="The week ahead"
          title={TITLE}
          subtitle={
            week
              ? `${shortDateIST(week.from)} — ${shortDateIST(
                  new Date(week.to.getTime() - 1)
                )}. ${member ? 'Check each organiser’s registration requirements.' : 'Preview the week’s picks. Sign in for the full digest, details and registration links.'}`
              : DESCRIPTION
          }
        />

        {failed || !week ? (
          <Card>
            <h2 className="t-sub text-[var(--ink)]">We could not load this week</h2>
            {/*
              STATED AS OUR FAULT AND AS UNKNOWN, both. The one thing this must not say is
              anything about how many events there are, because that is precisely what we
              failed to find out.
            */}
            <p className="mt-1.5 mb-4 text-[13.5px] leading-relaxed text-[var(--ink-2)]">
              We couldn’t load the weekly picks. Try again or check the event directory.
            </p>
            <RetryButton />
            <p className="mt-4 text-[12.5px] text-[var(--ink-2)]">
              <Link href="/events" className="text-[var(--accent)] hover:underline">
                Explore upcoming events
              </Link>
            </p>
          </Card>
        ) : (
          <div className="flex flex-col gap-6">
            <Card>
              <div className="grid grid-cols-3 gap-4">
                <Stat
                  label={`Next ${WEEKLY_WINDOW_DAYS} days`}
                  value={week.total}
                  sub={week.total === 1 ? 'tech event' : 'tech events'}
                />
                <Stat label="In person" value={week.inPerson} sub="worth the commute" tone="accent" />
                <Stat label="Free" value={week.free} sub="no entry fee" />
              </div>
            </Card>

            {week.events.length === 0 ? (
              <Card>
                {/* A REAL, TEMPORARY ANSWER — and it is only ever printed when the query
                    SUCCEEDED and returned nothing. See the header. */}
                <h2 className="t-sub text-[var(--ink)]">A quiet week</h2>
                <p className="mt-1.5 mb-4 text-[13.5px] leading-relaxed text-[var(--ink-2)]">
                  We haven’t found any events with open registration in the next {WEEKLY_WINDOW_DAYS} days.
                  Browse upcoming events to plan further ahead.
                </p>
                <Link
                  href="/events"
                  className="pressable inline-flex min-h-[44px] items-center rounded-full bg-[var(--accent)] px-5 text-label-md font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
                >
                  Look further ahead
                </Link>
              </Card>
            ) : (
              <section>
                <h2 className="t-sub text-[var(--ink)]">
                  {week.events.length === week.total
                    ? 'This week’s events'
                    : `Top ${week.events.length} picks this week`}
                </h2>
                <p className="mt-0.5 mb-3 text-[13px] text-[var(--ink-2)]">
                  {member ? 'We give more weight to in-person events and opportunities to meet the hosts.' : (
                    <Link href={loginHref('/digest')} className="inline-flex min-h-11 items-center font-semibold text-[var(--accent)] hover:underline">
                      Sign in to view all weekly picks →
                    </Link>
                  )}
                </p>
                {member ? (
                  <div className="rounded-[var(--r-flat)] border border-[var(--rule)] overflow-hidden">
                    <ViewerEventRows events={week.events} showDate />
                  </div>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {week.events.map(event => <EventGridCard key={event._id} event={event} preview />)}
                  </div>
                )}
                <p className="mt-3 text-sm text-[var(--ink-2)]">
                  {week.total > week.events.length && <>{week.total - week.events.length} more this week.{' '}</>}
                  <Link href={member ? '/events' : loginHref('/digest')} className="inline-flex min-h-11 items-center font-semibold text-[var(--accent)] hover:underline">
                    {member ? 'Browse all upcoming events' : 'Sign in for the full digest'}
                  </Link>
                </p>
              </section>
            )}

            <Card>
              <h2 className="t-sub text-[var(--ink)]">Get this by email</h2>
              <p className="mt-1.5 mb-4 text-[13.5px] leading-relaxed text-[var(--ink-2)]">
                Get upcoming Bengaluru tech events by email, ranked for your interests.
                Choose a daily email or a weekly email on Mondays. Delivery times can vary.
                Every email carries a one-tap unsubscribe that needs no sign-in.
              </p>
              {/*
                `/onboarding`, NOT `/settings`. The cadence radio group lives in
                `app/onboarding/OnboardingFlow.tsx` — `/settings` has a "Daily digest" panel that only
                offers a preview link and still describes the old `USER_EMAIL` arrangement. Sending a
                reader to the page that cannot change the thing is the "dead end that 403s on submit"
                shape this codebase already learned to avoid. MemberLink sends signed-out readers
                through sign-in and keeps /onboarding as the return destination.
              */}
              <MemberLink
                href="/onboarding"
                guestLabel="Sign in for email updates"
                memberLabel="Choose email frequency"
                className="pressable inline-flex min-h-[44px] items-center rounded-full bg-[var(--accent)] px-5 text-label-md font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
              />
            </Card>
          </div>
        )}
      </div>
    </AppShell>
  );
}
