/**
 * `isProtectedPath()` — which pages the client gate draws a sign-in wall for.
 *
 * This replaces `tests/proxy-session-cookie.test.ts`. That suite pinned `proxy.ts`'s cookie-name
 * matching, including the chunked-cookie case it was blind to. All of it is gone with the check
 * itself: the proxy could not verify a token (a made-up cookie returned 200 on every protected
 * page in production) and it locked out users with valid sessions, so the question moved to
 * `useSession()`. What survives from that work is the prefix-matching contract below, which is
 * the part that can still be got wrong.
 *
 * THE NEGATIVE HALF IS THE IMPORTANT HALF. Matching is by prefix, so `/card` would capture
 * `/c/<token>` under a sloppier comparison — and `/c/<token>` is the page a STRANGER opens from
 * somebody's QR code, with no account. Gating it means showing a sign-in wall for an account they
 * do not have and cannot get, which silently breaks the whole point of the scan feature.
 */
import { describe, it, expect } from 'vitest';
import {
  isProtectedPath,
  isAdminOnlyPath,
  PROTECTED_PATHS,
  ADMIN_ONLY_PATHS,
} from '../lib/protected-routes';

describe('isProtectedPath: the private pages', () => {
  for (const path of PROTECTED_PATHS) {
    it(`gates ${path}`, () => {
      expect(isProtectedPath(path)).toBe(true);
    });
  }

  it('gates nested paths under a private prefix', () => {
    expect(isProtectedPath('/folders/6a8c75ac1d13c5f121502f3c')).toBe(true);
    expect(isProtectedPath('/admin/events')).toBe(true);
  });

  it('gates a private path carrying a query string', () => {
    expect(isProtectedPath('/tracker?view=list')).toBe(true);
    expect(isProtectedPath('/calendar?date=2026-11-30')).toBe(true);
  });
});

describe('isProtectedPath: PUBLIC pages that must never be gated', () => {
  it('leaves the anonymous scan pages alone', () => {
    // The whole reason /card and /c/<token> are different top-level segments. A stranger with a
    // QR code has no account, so a sign-in wall here is a dead end, not a prompt.
    expect(isProtectedPath('/c/some-token')).toBe(false);
    expect(isProtectedPath('/f/some-token')).toBe(false);
  });

  it('leaves the public browsing surface alone', () => {
    for (const path of [
      '/',
      '/login',
      '/companies',
      '/events/6a8c75ac',
      '/delete-account',
      '/delete-account?complete=1',
    ]) {
      expect(isProtectedPath(path)).toBe(false);
    }
  });

  it('does not gate a path that merely starts with the same letters', () => {
    // `/card` must not swallow `/cards-guide`, and `/scan` must not swallow `/scanner-help`.
    expect(isProtectedPath('/cards-guide')).toBe(false);
    expect(isProtectedPath('/scanner-help')).toBe(false);
    expect(isProtectedPath('/settings-help')).toBe(false);
  });

  it('handles absent input', () => {
    expect(isProtectedPath(null)).toBe(false);
    expect(isProtectedPath(undefined)).toBe(false);
    expect(isProtectedPath('')).toBe(false);
  });
});

/**
 * `/my-events` — a user's own hand-added events. PRIVATE, and one word away from the most public page
 * in the app, `/events/<id>`, which every shared link opens with no account. Both directions pinned.
 */
describe('isProtectedPath: /my-events', () => {
  it('gates /my-events, its children and its query string', () => {
    expect(isProtectedPath('/my-events')).toBe(true);
    expect(isProtectedPath('/my-events/6a8c75ac1d13c5f121502f3c')).toBe(true);
    expect(isProtectedPath('/my-events?tab=past')).toBe(true);
  });

  it('does NOT gate the public event page or a same-prefix look-alike', () => {
    expect(isProtectedPath('/events/6a8c75ac1d13c5f121502f3c')).toBe(false);
    expect(isProtectedPath('/events')).toBe(false);
    expect(isProtectedPath('/my-events-guide')).toBe(false);
  });

  it('is signed-in only, not admin-only — any user can add, and so manage, their own events', () => {
    expect(isAdminOnlyPath('/my-events')).toBe(false);
  });
});

/**
 * `/follow-ups/<folderId>` — the screen the morning-after push opens. PRIVATE, and it sits beside two
 * things it must not be confused with: the public `/f/<token>` intake page (a stranger adding
 * themselves to a folder, no account) and the private `/folders`, which does NOT cover it by prefix.
 */
describe('isProtectedPath: /follow-ups', () => {
  it('gates the landing screen, bare and with the id a notification carries', () => {
    expect(isProtectedPath('/follow-ups')).toBe(true);
    expect(isProtectedPath('/follow-ups/6a8c75ac1d13c5f121502f3c')).toBe(true);
    expect(isProtectedPath('/follow-ups/6a8c75ac1d13c5f121502f3c?from=push')).toBe(true);
  });

  it('is listed in its own right — /folders does not cover it', () => {
    expect(PROTECTED_PATHS).toContain('/follow-ups');
    expect('/follow-ups/x'.startsWith('/folders')).toBe(false);
  });

  it('does NOT gate the public intake page or a same-prefix look-alike', () => {
    expect(isProtectedPath('/f/some-token')).toBe(false);
    expect(isProtectedPath('/follow-ups-guide')).toBe(false);
  });

  it('is signed-in only, not admin-only', () => {
    expect(isAdminOnlyPath('/follow-ups/6a8c75ac1d13c5f121502f3c')).toBe(false);
  });
});

describe('isAdminOnlyPath: the operator-only pages', () => {
  /**
   * `/add-event` IS NO LONGER ADMIN-ONLY, and this assertion is inverted on purpose.
   *
   * It used to read `expect(isAdminOnlyPath('/add-event')).toBe(true)`, with the reasoning that
   * `POST /api/events` refused non-admins so the form was a dead end. That was correct then. The
   * user-added-events work changed the route to `requireUser()`: a regular user now gets a real
   * outcome — `visibility: 'private'` for an event only they can see, or `'pending'` to offer it to
   * the shared feed — and only `visibility: 'public'` still re-checks the admin allowlist inside
   * the handler.
   *
   * So admin-gating the page would now REMOVE a feature rather than protect anything. It stays
   * PROTECTED (signed-in), which the assertion below pins, so this is a narrowing that was dropped
   * and not a gate that was lost.
   */
  it('does NOT gate /add-event — any signed-in user may add a private event or submit one', () => {
    expect(isAdminOnlyPath('/add-event')).toBe(false);
    // …but it still requires a session. Losing THIS would make it genuinely public.
    expect(isProtectedPath('/add-event')).toBe(true);
  });

  it('gates /admin and everything under it', () => {
    expect(isAdminOnlyPath('/admin')).toBe(true);
    expect(isAdminOnlyPath('/admin/events')).toBe(true);
  });

  /*
   * THE IMPORTANT INVARIANT: admin-only is a NARROWING of protected, never a replacement.
   *
   * The gate checks `isProtectedPath` first and returns early when it is false, so an entry that
   * appeared in ADMIN_ONLY_PATHS but not in PROTECTED_PATHS would never be reached — it would be
   * silently public. This asserts the containment rather than trusting two hand-kept lists.
   */
  it('every admin-only path is also a protected path', () => {
    for (const path of ADMIN_ONLY_PATHS) {
      expect(isProtectedPath(path)).toBe(true);
    }
  });

  it('does NOT gate the ordinary signed-in pages', () => {
    for (const path of ['/tracker', '/folders', '/settings', '/scan', '/card', '/dashboard']) {
      expect(isAdminOnlyPath(path)).toBe(false);
    }
  });

  it('does not gate public pages or same-prefix look-alikes', () => {
    expect(isAdminOnlyPath('/')).toBe(false);
    expect(isAdminOnlyPath('/login')).toBe(false);
    // `/admin` must not swallow a future `/administration-guide`, and `/add-event` must not
    // swallow `/add-events-help`.
    expect(isAdminOnlyPath('/administration-guide')).toBe(false);
    expect(isAdminOnlyPath('/add-events-help')).toBe(false);
    expect(isAdminOnlyPath(null)).toBe(false);
  });
});
