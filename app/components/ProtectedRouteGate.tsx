'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { clearGoogleLogin } from '@/lib/google-login-retry';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { currentPageTarget, loginHref } from '@/lib/auth-callback-url';
import { isAdminOnlyPath, isProtectedPath } from '@/lib/protected-routes';
import { DesktopNav, MobileBottomNav } from './NavBar';
import AppShell from './AppShell';
import DirectoryGoogleButton from './DirectoryGoogleButton';

/**
 * Shown to a signed-in user who is not an admin. Deliberately explains WHY rather than just
 * refusing: "adding events is an operator task" is actionable information, "403" is not.
 */
function AdminOnlyNotice() {
  return (
    <div className="min-h-screen bg-[var(--paper)]">
      <div className="mx-auto max-w-[520px] px-5 pt-24 text-center">
        <span
          aria-hidden="true"
          className="material-symbols-outlined mb-3 block text-[48px] text-[var(--ink-3)]"
        >
          shield_person
        </span>
        <h1 className="t-head text-[var(--ink)]">Admins only</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-[var(--ink-2)]">
          Adding events by hand changes what everyone sees, so it is limited to this
          deployment&apos;s operators. Everything else in your account is unaffected.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/"
            className="pressable inline-flex h-11 items-center justify-center rounded-full bg-[var(--accent)] px-6 text-[13.5px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent)]"
          >
            Back to events
          </Link>
          <Link
            href="/tracker"
            className="pressable inline-flex h-11 items-center justify-center rounded-full bg-[var(--surface)] px-6 text-[13.5px] font-semibold text-[var(--ink)] shadow-[inset_0_0_0_1px_var(--hairline-strong)] hover:bg-[var(--paper)]"
          >
            Your tracker
          </Link>
        </div>
      </div>
    </div>
  );
}

/**
 * The signed-in gate for private pages, replacing the cookie-name check in `proxy.ts`.
 *
 * THE BUG THIS FIXES. The proxy decided "are you signed in" by looking for a session cookie by
 * name in the edge runtime. It had no secret to verify a token with, so the check was only ever
 * "is a cookie present" — worth nothing as security (a made-up cookie returned 200 on every
 * protected page) — and it produced false negatives on real sessions, which is a total lockout.
 * Confirmed from the app's own screen: `/login?callbackUrl=%2Ffolders` reported "You're already
 * signed in as <address>", meaning `/api/auth/session` could read a valid session while the
 * proxy had just refused the navigation that led there.
 *
 * This asks `useSession()` instead — the same session the API routes see through `auth()`, so
 * the page and its data can no longer disagree about whether you are signed in.
 *
 * THREE STATES, and `loading` is the one that matters. `useSession()` starts as `loading` on
 * every fresh document load, and treating that as signed-out would flash a sign-in wall at a
 * signed-in user on every hard navigation — the same false-negative class of bug, just moved to
 * the client. So loading RENDERS THE PAGE: the pages fetch their own data and already tolerate a
 * request that lands before the session resolves, and a brief empty state is much cheaper than a
 * wrongly-shown login prompt. Only a settled `unauthenticated` gates.
 *
 * IT IS NOT A SECURITY BOUNDARY AND MUST NOT BE MISTAKEN FOR ONE. It runs in the browser, so it
 * can be bypassed with devtools. That is fine, and unchanged from before: every private API route
 * enforces `requireUser()` / `requireAdmin()`, and `/admin` re-checks the session and the
 * allowlist in a server component before emitting any admin markup. This decides what to DRAW.
 */
export default function ProtectedRouteGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session, status } = useSession();

  useEffect(() => {
    if (status === 'authenticated') clearGoogleLogin();
  }, [status]);

  if (!isProtectedPath(pathname)) return <>{children}</>;
  if (pathname === '/calendar' && (status !== 'authenticated' || !session?.user?.id)) {
    return (
      <AppShell title="Calendar">
        {status === 'loading' ? (
          <p data-pulseblr-route="calendar" role="status" className="mx-auto max-w-xl px-5 pt-16 text-[var(--ink-2)]">Loading calendar…</p>
        ) : (
          <section data-pulseblr-route="calendar" className="mx-auto max-w-xl px-5 py-16 md:py-24">
            <span aria-hidden="true" className="material-symbols-outlined mb-5 text-[32px] text-[var(--accent)]">calendar_month</span>
            <h1 className="t-display text-[var(--ink)]">Your event calendar</h1>
            <p className="mt-4 max-w-[44ch] leading-relaxed text-[var(--ink-2)]">
              Sign in to explore Bengaluru events by date and plan which ones to attend.
            </p>
            <div className="mt-7"><DirectoryGoogleButton source="calendar" /></div>
            <Link href="/" className="mt-5 inline-flex min-h-11 items-center font-semibold text-[var(--accent)] hover:underline">
              View featured events
            </Link>
          </section>
        )}
      </AppShell>
    );
  }


  /*
   * ADMIN-ONLY PAGES: refuse a signed-in NON-admin here rather than at submit time.
   *
   * `/add-event` used to be offered to everyone while `POST /api/events` is gated by
   * `requireAdmin()` — so a regular user could fill in the entire form and only learn on submit
   * that the write was refused. Saying so up front is the difference between a boundary and a
   * trap. `/admin` does not rely on this (it re-checks server-side and redirects), so this is
   * belt-and-braces there.
   *
   * Checked only once the session is SETTLED and authenticated: during `loading`, `isAdmin` is
   * simply absent, and treating that as "not an admin" would flash this panel at an admin on
   * every hard navigation — the same false-negative bug that made the proxy gate unusable.
   */
  if (status === 'authenticated' && isAdminOnlyPath(pathname) && !session?.user?.isAdmin) {
    return <AdminOnlyNotice />;
  }

  if (status !== 'unauthenticated') return <>{children}</>;

  const signInHref = () => {
    const location = typeof window === 'undefined' ? undefined : window.location;
    const target = currentPageTarget(location, pathname);
    return loginHref(target + (location?.pathname === pathname ? location.hash : ''));
  };

  return (
    <div className="min-h-screen bg-[var(--paper)]">
      {/* The navigation stays. This screen REPLACES the page, and without it an installed iPhone
          app — which has no browser back button — could leave only through the "browse events"
          link. Every tab is still one tap away, exactly as on the page the user asked for. */}
      <DesktopNav />
      <div className="mx-auto max-w-[520px] px-5 pt-24 text-center">
        <span
          aria-hidden="true"
          className="material-symbols-outlined mb-3 block text-[48px] text-[var(--ink-3)]"
        >
          lock
        </span>
        <h1 className="t-head text-[var(--ink)]">Sign in to continue</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-[var(--ink-2)]">
          This page is private to your account — the events you saved, the people you met, and
          when to follow up.
        </p>

        {/* `hover:bg-[var(--accent)]` — a no-op hover, as `ui.tsx`'s Button tones do. It was
            `hover:bg-blue-600`, a Tailwind palette blue that flashed over the canopy-green accent
            on every desktop hover: not one of the nine palette values. */}
        <Link
          href={signInHref()}
          onClick={(event) => {
            if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            router.push(signInHref());
          }}
          className="pressable mt-6 inline-flex h-11 items-center justify-center rounded-full bg-[var(--accent)] px-6 text-[13.5px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent)]"
        >
          Sign in with Google
        </Link>

        <p className="mt-5 text-[13px] text-[var(--ink-2)]">
          or{' '}
          <Link href="/" className="font-semibold text-[var(--accent)] hover:underline">
            view featured events
          </Link>
        </p>
      </div>
      <MobileBottomNav />
    </div>
  );
}
