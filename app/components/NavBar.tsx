'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import ThemeToggle from './ThemeToggle';
import { useEventReturnLink } from './EventReturn';
import Logo from './Logo';
import { currentPageTarget, loginHref } from '@/lib/auth-callback-url';
import { Suspense, type MouseEvent, type ReactNode } from 'react';

type SignInProps = { className: string; children: ReactNode };

// Keep a real link with all current filters even when opened in a new tab.
// Only this link depends on search params on otherwise static public pages.
export function SignInLink({ className, children }: SignInProps) {
  const pathname = usePathname();
  return (
    <Suspense fallback={<Link href={loginHref(pathname)} className={className}>{children}</Link>}>
      <SignInTarget className={className}>{children}</SignInTarget>
    </Suspense>
  );
}

function SignInTarget({ className, children }: SignInProps) {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  return (
    <Link
      href={loginHref(pathname + (params.size ? '?' + params : ''))}
      onClick={event => {
        if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        router.push(loginHref(currentPageTarget(window.location) + window.location.hash));
      }}
      className={className}
    >
      {children}
    </Link>
  );
}

function headerActionHref(route: '/scan' | '/card', returnTo: string) {
  const params = new URLSearchParams({ returnTo: encodeURIComponent(returnTo) });
  if (route === '/scan') params.set('mode', 'type');
  return `${route}?${params}`;
}

function HeaderActions({ mobile = false }: { mobile?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const navigate = (event: MouseEvent<HTMLAnchorElement>, route: '/scan' | '/card') => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const returnTo = window.location.pathname + window.location.search + window.location.hash;
    router.push(headerActionHref(route, returnTo));
  };

  return <>
    <Link href={headerActionHref('/scan', pathname || '/')} onClick={event => navigate(event, '/scan')}
      aria-label="Add people" title="Add people" className="masthead-action masthead-add pressable">
      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">person_add</span>
      <span className={mobile ? '' : 'hidden lg:inline'}>Add people</span>
    </Link>
    <Link href={headerActionHref('/card', pathname || '/')} onClick={event => navigate(event, '/card')}
      aria-label="My card" title="My card" className="masthead-action masthead-card pressable">
      <span aria-hidden="true" className="material-symbols-outlined text-[17px]">badge</span>
      <span>My card</span>
    </Link>
  </>;
}


/**
 * The full navigation, as shown on desktop where there is room for all of it.
 *
 * `mobile: false` keeps an entry OUT of the phone's bottom bar. The bar gives every entry
 * `flex-1`, so at 390px six entries are already ~65px each and "Companies" sits close to
 * truncating; a seventh would drop every slot to ~56px. Since "People" is the surface you
 * reach for while standing at an event, and adding an event by hand is a desk task, `Add`
 * yields its slot rather than shrinking everything.
 */
/**
 * `adminOnly` is optional and, right now, unused by every entry — so the type is declared rather
 * than inferred. Without the annotation TypeScript narrows the element type to exactly the keys
 * present, and `link.adminOnly` in the filter below stops compiling the moment nothing sets it.
 *
 * The MECHANISM is kept even though no entry needs it today: it was built to hide `Add` from
 * non-admins, and that entry has since been un-gated (see the note on it). Keeping the filter means
 * the next operator-only surface is one property away instead of a re-implementation, and a
 * dummy entry to satisfy the inference would be worse than saying this out loud.
 */
type NavLink = {
  href: string;
  label: string;
  icon: string;
  mobile: boolean;
  adminOnly?: boolean;
};

const NAV_LINKS: NavLink[] = [
  { href: '/', label: 'Home', icon: 'home', mobile: true },
  { href: '/events', label: 'Events', icon: 'explore', mobile: true },
  /**
   * The member bar keeps Companies off the main row. PublicHeader links to
   * the public company directory for visitors exploring event hosts.
   *
   * The directory deliberately lists companies with NOTHING scheduled, and hosts the registry does
   * not recognise, so that the coverage gap is visible rather than hidden. That is an operator's
   * view of the corpus, not a reader's: measured today, 44 of 375 companies have any events, so a
   * visitor met a mostly-empty directory and no way to tell that was intentional.
   *
   * THE ROUTE IS STILL PUBLIC AND STILL WORKS, deliberately — `app/events/[id]/page.tsx` links to
   * `/companies?q=<name>` from every event that names a company, and gating the page would turn
   * that into a sign-in wall for a reader following a link about the event they are looking at.
   * This removes a top-level destination, not a capability.
   */
  { href: '/calendar', label: 'Calendar', icon: 'calendar_today', mobile: true },
  { href: '/tracker', label: 'Tracker', icon: 'bookmarks', mobile: true },
  /**
   * "People" now points at the cross-folder list, not the folder list.
   *
   * It pointed at `/folders`, which answers "who did I meet at this event" — the right question on
   * the day and the wrong one a week later, when what you want is "who do I know at Razorpay". The
   * folder list is still one tap away from `/people` and is where you go to scan into a specific
   * event, so nothing is buried; the label just now leads to the thing it names.
   *
   * `useIsActive` matches by `startsWith`, so `/people` and `/folders` highlight independently and
   * a visit to a folder does not light up this item. That is intended — they are different screens.
   */
  { href: '/people', label: 'People', icon: 'groups', mobile: true },
  /**
   * NO LONGER `adminOnly`, and that reversal is deliberate — not a merge accident.
   *
   * It was made admin-only on the reasoning that "`POST /api/events` is gated by
   * `requireAdmin()`, so offering this to everyone was a dead end: a regular user could fill in
   * the whole form and only learn on submit that the write was refused." That reasoning was
   * exactly right at the time, and the user-added-events work removed its premise:
   * `POST /api/events` is now `requireUser()`, and a regular user gets a real outcome —
   * `visibility: 'private'` for an event only they can see, or `'pending'` to submit it for the
   * shared feed. Only `visibility: 'public'` still re-checks the admin allowlist.
   *
   * So the form is no longer a dead end for a reader, and hiding it would remove the feature.
   * The curation concern it named is answered by the review queue at /admin → Submissions rather
   * than by hiding the entry point.
   */
  { href: '/add-event', label: 'Add event', icon: 'add_circle', mobile: false },
  { href: '/settings', label: 'Settings', icon: 'settings', mobile: true },
];

/** Six entries at most, which is what the bar can hold legibly. */
const MOBILE_NAV_LINKS = NAV_LINKS.filter(link => link.mobile);

function useIsActive() {
  const pathname = usePathname();
  return (href: string) => pathname === href || (href !== '/' && pathname.startsWith(href + '/'));
}

function BrandLink() {
  return (
    <Link href="/" aria-label="PulseBLR home" className="masthead-brand">
      <span className="masthead-mark"><Logo className="size-5" /></span>
      <span>PulseBLR</span>
    </Link>
  );
}

export function DesktopNav() {
  const isActive = useIsActive();
  const directory = useEventReturnLink('directory');
  const { data: session } = useSession();

  return (
    <nav aria-label="Main navigation" className="masthead hidden md:flex fixed top-0 w-full h-14 z-50">
      <div className="flex justify-between items-center gap-3 w-full max-w-[1240px] mx-auto px-4 lg:px-8">
        <BrandLink />
        <div className="flex items-center gap-2.5 min-[69rem]:gap-5">
          {NAV_LINKS.filter(link => !link.adminOnly || session?.user?.isAdmin).map(link => {
            const active = isActive(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                {...(link.href === '/events' ? directory : {})}
                aria-current={active ? 'page' : undefined}
                className="masthead-link"
              >
                {link.label}
              </Link>
            );
          })}

          {/* Admin, for admins only. `isAdmin` comes from the session and is a COURTESY
              -- it decides whether to draw a link, nothing more. /admin re-checks on the
              server and every admin API route is gated by requireAdmin(), so editing this
              flag in devtools buys a 403, not access. */}
          {session?.user?.isAdmin && (
            <Link
              href="/admin"
              aria-current={isActive('/admin') ? 'page' : undefined}
              className="masthead-link"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[16px]">shield_person</span>
              Admin
            </Link>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 lg:gap-2.5">
          <ThemeToggle />
          <HeaderActions />
          {/**
           * Branch on whether there IS a user, not on whether they have an avatar.
           *
           * Branching on `image` showed a "Sign in" link to anybody signed in without a picture —
           * every dev-login session, and any Google account with no photo — while the Admin link
           * sat right next to it. A monogram fallback covers the missing image.
           */}
          {session?.user ? (
            /* NAMED FOR WHERE IT GOES, not for who you are. The avatar's alt was the user's own name, so
               a screen reader announced "link, Naga Sai Rahul Vudumula" for what is the Dashboard
               link — purpose unclear from the name (2.4.4). The monogram fallback put `aria-label`
               on a bare <span>, where it is not reliably announced at all. The picture is now
               decorative and the link carries the name. */
            <Link
              href="/dashboard"
              title="Profile and dashboard"
              aria-label={`Dashboard and profile${session.user.name ? `, signed in as ${session.user.name}` : ''}`}
              className="flex min-h-11 min-w-11 items-center justify-center hover:opacity-80 transition-opacity"
            >
              {session.user.image ? (
                // eslint-disable-next-line @next/next/no-img-element -- Google avatar CDN
                <img
                  src={session.user.image}
                  alt=""
                  className="w-8 h-8 rounded-full object-cover border border-[var(--rule)]"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="grid h-8 w-8 place-items-center rounded-full border border-[var(--rule)] bg-[var(--paper)] text-[12px] font-bold text-[var(--ink-2)]"
                >
                  {(session.user.name || session.user.email || '?').trim().charAt(0).toUpperCase()}
                </span>
              )}
            </Link>
          ) : (
            <SignInLink className="masthead-link">Sign in</SignInLink>
          )}
        </div>
      </div>
    </nav>
  );
}

export function MobileHeader({ title }: { title?: string }) {
  return (
    <header className="masthead md:hidden fixed top-0 w-full h-14 z-50 flex items-center justify-between gap-2 px-3.5">
      <BrandLink />
      {title && <span className="sr-only">{title}</span>}
      <div className="flex shrink-0 items-center gap-1 sm:gap-2"><ThemeToggle /><HeaderActions mobile /></div>
    </header>
  );
}

export function MobileBottomNav() {
  const isActive = useIsActive();
  const directory = useEventReturnLink('directory');

  return (
    <nav
      aria-label="Main navigation"
      className="pocket-nav fixed bottom-0 w-full md:hidden flex justify-around items-center px-2 pt-1.5 z-50"
      // Keep the bar clear of the iOS home indicator.
      style={{ paddingBottom: 'max(6px, env(safe-area-inset-bottom))' }}
    >
      {MOBILE_NAV_LINKS.map(link => {
        const profile = link.href === '/settings';
        const active = isActive(link.href) || (profile && isActive('/dashboard'));
        return (
          <Link
            key={link.href}
            href={link.href}
            {...(link.href === '/events' ? directory : {})}
            aria-current={active ? 'page' : undefined}
            aria-label={profile ? 'Profile and settings' : undefined}
            className="pocket-link"
          >
            <span aria-hidden="true" className="pocket-icon">
              <span className="material-symbols-outlined text-[20px]"
                style={{ fontVariationSettings: `'FILL' ${active ? 1 : 0}, 'wght' ${active ? 540 : 400}` }}>
                {profile ? 'account_circle' : link.icon}
              </span>
            </span>
            <span className="pocket-label">
              {profile ? 'Profile' : link.label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
