'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import type { Pagination } from '@/lib/event-types';

type Position = {
  from: string;
  to: string;
  page: number;
  top: number;
  linkIndex: number;
  keyboard: boolean;
};

type ReturnTarget = 'directory' | 'origin';

export function canRestoreEventList(
  target: ReturnTarget,
  position: Pick<Position, 'from' | 'to'> | undefined,
  pathname: string,
  historyLength: number,
) {
  if (!position || position.to !== pathname || historyLength <= 1) return false;
  // The Events tab must always reach /events. Only the detail's Back link
  // can return to another origin such as Home, Calendar or a topic page.
  return target === 'origin' || new URL(position.from).pathname === '/events';
}

const Listing = createContext<{
  updatePage: (page: number) => Position | undefined;
  cameFromList: (target: ReturnTarget) => boolean;
} | null>(null);

function eventLinks(path: string) {
  return Array.from(document.querySelectorAll<HTMLAnchorElement>(`main a[href^="${path}"]`))
    .filter(link => link.pathname === path && link.offsetHeight);
}

// Native back restores the query string, but the list is fetched after navigation. Keep only
// the clicked link and its viewport position in this tab, never a copy of the user's results.
export function EventReturn({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const listing = useRef<{ page: number; position?: Position }>({ page: 1 });
  const navigation = useMemo(() => ({
    updatePage(page: number) {
      listing.current.page = page;
      return listing.current.position;
    },
    cameFromList(target: ReturnTarget) {
      return canRestoreEventList(target, listing.current.position, location.pathname, history.length);
    },
  }), []);

  useEffect(() => {
    const state = listing.current;
    function remember(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      if (!link || link.target || link.origin !== location.origin || link.hasAttribute('data-event-back')) return;
      state.position = /^\/events\/[a-z0-9-]+$/i.test(link.pathname) && !pathname.startsWith('/events/')
        ? {
            from: location.href,
            to: link.pathname,
            page: state.page,
            top: link.getBoundingClientRect().top,
            linkIndex: eventLinks(link.pathname).indexOf(link),
            keyboard: event.detail === 0,
          }
        : undefined;
    }
    document.addEventListener('click', remember, true);
    return () => document.removeEventListener('click', remember, true);
  }, [pathname]);

  useEffect(() => {
    const state = listing.current;
    const position = state.position;
    if (!position || position.to === pathname) return;
    if (location.href !== position.from) {
      state.position = undefined;
      return;
    }

    // Stop waiting as soon as the reader interacts or the route changes again.
    const controller = new AbortController();
    const observer = new MutationObserver(restore);
    const timeout = window.setTimeout(stop, 10000);
    function stop() {
      if (state.position === position) state.position = undefined;
      window.clearTimeout(timeout);
      observer.disconnect();
      controller.abort();
    }
    function restore() {
      if (!position || state.position !== position || location.href !== position.from) return stop();
      const links = eventLinks(position.to);
      const link = links[position.linkIndex] ?? links.find(item => item.tabIndex >= 0);
      if (!link) return;
      stop();
      // Also return horizontally scrolled feature rails to the selected edition.
      const rail = link.closest('#featured-events');
      const card = link.closest('article');
      if (rail && card) {
        const index = Array.from(rail.children).indexOf(card);
        if (index >= 0) rail.scrollTo({ left: index * rail.clientWidth, behavior: 'instant' });
      }
      window.scrollBy({ top: link.getBoundingClientRect().top - position.top, behavior: 'instant' });
      if (position.keyboard) link.focus({ preventScroll: true });
    }
    for (const event of ['wheel', 'pointerdown', 'keydown', 'touchstart']) {
      window.addEventListener(event, stop, { signal: controller.signal, passive: true });
    }
    observer.observe(document.body, { childList: true, subtree: true });
    restore();
    return stop;
  }, [pathname]);

  return <Listing.Provider value={navigation}>{children}</Listing.Provider>;
}

// Only replay pages that were already open. Use the feed's normal failure and concurrency guards.
export function useFeedReturn(pagination: Pagination | null, loading: boolean, loadMore: (trigger: 'auto') => void) {
  const listing = useContext(Listing);
  useEffect(() => {
    const position = listing?.updatePage(pagination?.page ?? 1);
    if (!loading && pagination?.hasMore && position?.from === location.href && pagination.page < position.page) {
      loadMore('auto');
    }
  }, [listing, pagination, loading, loadMore]);
}

// Keep the real href for direct entry and new tabs. A same-tab return can also
// recover the filtered page, scroll position and keyboard focus from history.
export function useEventReturnLink(target: ReturnTarget) {
  const listing = useContext(Listing);
  const router = useRouter();
  return {
    'data-event-back': true,
    onNavigate(event: { preventDefault: () => void }) {
      if (!listing?.cameFromList(target)) return;
      event.preventDefault();
      router.back();
    },
  };
}

export function BackToEvents() {
  const back = useEventReturnLink('origin');
  return (
    <Link
      href="/events"
      {...back}
      className="pressable inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[var(--ink-2)] hover:text-[var(--accent)] transition-colors"
    >
      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">arrow_back</span>
      Back to events
    </Link>
  );
}
