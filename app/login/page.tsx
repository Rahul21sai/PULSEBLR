'use client';

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect } from 'react';
import DirectoryGoogleButton from '@/app/components/DirectoryGoogleButton';
import { clearGoogleLogin, interruptedGoogleLogin } from '@/lib/google-login-retry';
import { previewSource } from '@/lib/preview-return';
import { safeCallbackUrl } from '@/lib/auth-callback-url';
import { discardSave, interruptedSaveLogin, saveReturnHref } from '@/lib/tracker/save-intent';

function LoginBody() {
  const searchParams = useSearchParams();
  const { data: session, status } = useSession();

  /*
   * WHERE TO GO AFTER SIGNING IN.
   *
   * This used to be a hard-coded `'/'`, which silently discarded the `?callbackUrl=` that
   * `proxy.ts` attaches when it bounces someone off a protected page. The effect: tap
   * "Tracker", sign in, and land on the HOME page — which is indistinguishable from the
   * sign-in having failed, and is why this was reported as "clicking the tracker just sends
   * me to the sign-in page".
   *
   * `safeCallbackUrl` is not decoration: the value comes from the URL, so forwarding it
   * unchecked would be an open redirect. See `lib/auth-callback-url.ts`.
   *
   * It is written today by `ProtectedRouteGate` and `SaveButton` (both via `loginHref`), and it
   * can carry a QUERY STRING — a share into the installed app arrives as
   * `/add-event?title=…&text=…&url=…` and the shared content is nothing but that query.
   * `searchParams.get()` has already decoded the one layer `loginHref` added, and
   * `safeCallbackUrl` returns what is left verbatim; `signIn()` then posts it inside a
   * `URLSearchParams` body, which round-trips exactly. Decoding it anywhere on this path a second
   * time is what used to drop or split the share, so do not add a `decodeURIComponent` here.
   */
  const callbackUrl = safeCallbackUrl(searchParams.get('callbackUrl'));

  const saveNonce = searchParams.get('saveIntent');
  const invitation = callbackUrl.startsWith('/exchange/');
  const publicCard = callbackUrl.startsWith('/c/');
  const cardReturn = !saveNonce && (invitation || publicCard);
  // A Save started on the guest home always came from a featured event.
  const retrySource = previewSource(searchParams.get('preview')) ??
    (saveNonce && callbackUrl.split(/[?#]/, 1)[0] === '/' ? 'home' : undefined);
  const afterSignIn = saveNonce ? saveReturnHref(saveNonce, callbackUrl) : callbackUrl;
  const detail = callbackUrl.startsWith('/events/');
  const companies = /^\/companies(?:[/?#]|$)/.test(callbackUrl);
  const directory = /^\/events(?:[?#]|$)/.test(callbackUrl);
  const signInTitle = detail ? 'Sign in for event details and registration'
    : companies ? 'Sign in to explore companies'
    : directory ? 'Sign in to explore all events'
    : callbackUrl === '/digest' ? 'Sign in for the full weekly digest'
    : 'Sign in';
  // Cancelling must always land on a public page, even when following a saved deep link.
  const publicReturn = cardReturn || callbackUrl === '/' || /^\/(?:digest|topics)(?:[/?#]|$)/.test(callbackUrl);
  const browseHref = publicReturn ? callbackUrl : '/events';
  const browseLabels = { calendar: 'Return to calendar', topic: 'Return to topic', home: 'View featured events' };
  const browseLabel = cardReturn ? 'Back to the card' : publicReturn && retrySource ? browseLabels[retrySource] : 'Browse event previews';

  const router = useRouter();
  const authError = searchParams.get('error');
  useEffect(() => {
    if (!authError || saveNonce || searchParams.has('callbackUrl')) return;
    try {
      const interrupted = interruptedGoogleLogin() ?? interruptedSaveLogin();
      if (interrupted) router.replace(interrupted + '&error=' + encodeURIComponent(authError));
    } catch { /* Storage can be disabled. */ }
  }, [authError, router, saveNonce, searchParams]);

  function cancelPendingSave() {
    clearGoogleLogin();
    try {
      if (saveNonce) discardSave(saveNonce);
    } catch { /* Storage can be disabled. */ }
  }

  /*
   * ALREADY SIGNED IN — show that, rather than a sign-in form.
   *
   * Reaching this page with a live session is not a hypothetical: `proxy.ts` decides on the
   * presence of the session COOKIE, while this component reads the session through
   * `/api/auth/session`. When those two disagree the user is bounced here holding a perfectly
   * good session and shown a "Sign in" button, which reads as the app having forgotten them.
   *
   * Deliberately a BUTTON, not an automatic redirect. If the proxy is going to bounce this
   * navigation again, an auto-redirect turns one confusing screen into an infinite loop — a
   * strictly worse failure. A button makes the state legible and leaves the user in control,
   * and naming the account they are signed in as is what turns "it keeps asking me to sign in"
   * into something diagnosable from the screen alone.
   */
  const signedIn = status === 'authenticated' && Boolean(session?.user);

  return (
    <div className="min-h-screen bg-[var(--paper)] px-5 py-12 md:py-0 md:grid md:min-h-screen md:place-items-center">
      <div className="mx-auto w-full max-w-[880px] md:grid md:grid-cols-[1.15fr_1fr] md:items-center md:gap-14">
        {/* ── The thesis ──────────────────────────────────────────────────────
            Stated as the job the product does, not as a feature list. */}
        <div className="mb-10 md:mb-0">
          <Link
            href="/"
            onClick={cancelPendingSave}
            className="inline-flex items-center gap-2 text-[15px] font-bold tracking-[-0.02em] text-[var(--ink)]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            <span className="grid h-6 w-6 place-items-center rounded-[7px] bg-[var(--ink)] text-[11px] font-bold text-[var(--accent-ink)]">
              P
            </span>
            PulseBLR
          </Link>

          <h1 className="t-display mt-7 text-[var(--ink)]">
            {cardReturn ? (invitation ? 'Exchange cards' : 'Save this card') : <>Find your next<br />Bengaluru event.</>}
          </h1>

          <p className="mt-4 max-w-[42ch] text-[15px] leading-relaxed text-[var(--ink-2)]">
            {cardReturn
              ? (invitation ? 'After sign-in, you’ll return to the invitation. Review your details and accept to save each other in People.'
                : 'After sign-in, you’ll return to the card. You can save it privately in People.')
              : 'Find events with Ask Pulse, open registration links and keep in touch with people you meet.'}
          </p>

          {!cardReturn && <ul className="mt-7 space-y-3.5">
            {[
              {
                icon: 'bookmarks',
                title: 'Track what you are going to',
                body: 'A board of interested, going and attended.',
              },
              {
                icon: 'group',
                title: 'Remember who you met',
                body: 'Name, role, company, and what you actually talked about.',
              },
              {
                icon: 'alarm',
                title: 'Get nudged to follow up',
                body: 'Before the conversation goes cold.',
              },
            ].map(item => (
              <li key={item.icon} className="flex items-start gap-3">
                <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--surface)] shadow-[inset_0_0_0_1px_var(--hairline)]">
                  <span aria-hidden="true" className="material-symbols-outlined text-[16px] text-[var(--accent)]">
                    {item.icon}
                  </span>
                </span>
                <div className="min-w-0">
                  <p className="text-[13.5px] font-semibold text-[var(--ink)]">{item.title}</p>
                  <p className="text-[13px] text-[var(--ink-2)] tracking-[0]">{item.body}</p>
                </div>
              </li>
            ))}
          </ul>}
        </div>

        {/* ── The action ─────────────────────────────────────────────────── */}
        <div className="rounded-[var(--r-flat)] border border-[var(--rule)] p-7 md:p-8">
          <h2 className="t-head text-[var(--ink)]">
            {signedIn ? 'You’re already signed in' : saveNonce ? 'Sign in to save this event' : signInTitle}
          </h2>
          <p className="mt-1 text-[13.5px] leading-relaxed text-[var(--ink-2)]">
            {signedIn ? (
              <>
                as{' '}
                <span className="font-semibold text-[var(--ink)]">
                  {session?.user?.email || session?.user?.name}
                </span>
                . If you were sent here from another page, continue below.
              </>
            ) : (
              'Your Google account works for both sign-up and sign-in.'
            )}
          </p>

          {/* Signed in already: offer the way onward instead of a second sign-in. A plain link,
              so it is a fresh navigation the proxy re-evaluates — and if it bounces back here,
              the loop is visible to the user rather than spinning invisibly. */}
          {signedIn && (
            <Link
              href={afterSignIn}
              className="pressable mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-6 text-[14.5px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent)]"
            >
              Continue
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                arrow_forward
              </span>
            </Link>
          )}

          {!signedIn && (
            <DirectoryGoogleButton source="login" callbackUrl={callbackUrl} saveNonce={saveNonce} retrySource={retrySource}
              className="pressable mt-6 flex min-h-12 w-full items-center justify-center gap-3 rounded-full bg-[var(--accent)] px-6 text-[14.5px] font-semibold text-[var(--accent-ink)] disabled:opacity-60" />
          )}

          {!signedIn && (
            <p className="mt-3 text-center text-[12px] leading-relaxed text-[var(--ink-2)]">
              By continuing, you agree to the{' '}
              <Link href="/terms" className="font-semibold text-[var(--accent)] hover:underline">
                Terms
              </Link>{' '}
              and{' '}
              <Link href="/privacy" className="font-semibold text-[var(--accent)] hover:underline">
                Privacy Policy
              </Link>
              .
            </p>
          )}

          {authError && (
            <p className="mt-3 rounded-xl border-l-2 border-l-[var(--live)] bg-[var(--paper)] px-3.5 py-2.5 text-[12.5px] text-[var(--live)]" role="alert">
              Sign-in didn’t finish. Try Google again to continue where you left off.
            </p>
          )}

          <div className="mt-6 flex items-center gap-3">
            <span aria-hidden="true" className="h-px flex-1 bg-[color:var(--hairline)]" />
            <span className="t-label text-[var(--ink-2)]">or</span>
            <span aria-hidden="true" className="h-px flex-1 bg-[color:var(--hairline)]" />
          </div>

          <Link
            href={browseHref}
            onClick={cancelPendingSave}
            className="pressable mt-6 flex h-11 w-full items-center justify-center gap-1.5 rounded-full bg-[var(--surface)] text-[13.5px] font-semibold text-[var(--ink)] shadow-[inset_0_0_0_1px_var(--hairline-strong)] hover:bg-[var(--paper)]"
          >
            {browseLabel}
            <span aria-hidden="true" className="material-symbols-outlined text-[16px]">arrow_forward</span>
          </Link>

          <p className="mt-5 text-[12px] leading-relaxed text-[var(--ink-2)]">
            We store your name, email and profile picture from Google, and the events and
            contacts you choose to save. Read the{' '}
            <Link href="/privacy" className="font-semibold text-[var(--accent)] hover:underline">
              privacy policy
            </Link>
            {' '}or learn how to{' '}
            <Link href="/delete-account" className="font-semibold text-[var(--accent)] hover:underline">
              delete your account
            </Link>
            .
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * The Suspense boundary `useSearchParams()` requires.
 *
 * The fallback is the page background rather than a spinner: this route resolves in a tick, and
 * a flash of loading chrome on the sign-in screen reads as a failure to a user who has already
 * been told twice that they need to sign in.
 */
export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--paper)]" />}>
      <LoginBody />
    </Suspense>
  );
}
