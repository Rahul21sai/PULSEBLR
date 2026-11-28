# Verification — 27 October 2026

Implemented on `codex/hobnob-people` in the managed `hobnob-people` worktree. Main stayed at
`a7182e1`, including its pre-existing uncommitted changes. No push, merge, deployment, application
dependency or external photo storage service was introduced.

| Check | Final result |
| --- | --- |
| Unit suite | 1,813 tests across 57 suites passed; baseline was 1,688 across 48 |
| TypeScript | `tsc --noEmit --incremental false` exit 0 |
| Production build | `next build --webpack` exit 0 against the final frozen product source |
| Full ESLint | Exit 0, no errors; one existing custom-font warning in `app/layout.tsx` |
| Final changed-file lint | Exit 0 after the last UI, reconnect and diagnostic changes |
| Anonymous auth diagnostic | 78 checks passed |
| New live integration diagnostic | 82 checks passed |
| Contact flow / person write path / spine / identity | 45 / 47 / 9 / 15 checks passed |
| Production worker browser checks | 16 passed |
| Scanner and shared picker browser scenarios | 9 passed |
| Public exchange and live People browser scenarios | 8 passed, plus reconnect listener verification |
| Diagnostic server/database guard | Matching server accepted; temporary 404 server refused with one GET and zero HTTP mutations; canary removed in both cases |
| Synthetic fixture cleanup | Passed; retained state file removed |
| Independent source review | No unresolved actionable P1/P2 after the diagnostic guard repair |

The worktree reuses installed dependencies through a junction. Webpack was selected using
`node node_modules/next/dist/bin/next build --webpack`; this avoids Turbopack's restriction on
dependencies outside a worktree. Final unit and type checks used their installed CLI entrypoints.

The auth diagnostic's first cold run timed out compiling one existing event route. After that route
was warm, the complete rerun passed all 78 checks. No auth assertion was removed or weakened.

Two existing blockers were repaired: the standalone environment loader skipped CRLF assignments
(a failing regression test now covers the real loader), and an unused export on the admin page
violated Next's generated page-module contract. The production build now passes that check.

## Evidence boundaries

- All persisted test data used synthetic accounts in `pulseblr_hobnob_20261027`. Test setup proves
  that the localhost API reads a fresh marker from the same guarded database before it signs in
  or writes through the API. Cleanup is scoped to those exact synthetic users and fixture events.
- `capture-qa.md` describes browser-intercepted scanner scenarios and real QR PNG decoding through
  the production engine. A physical camera was not exercised.
- `public-qa.md` describes actual local People/card reads and one disposable visitor capture,
  together with explicitly mocked failure/empty/queued scenarios. Reconnect emitted a sync payload;
  that specific browser sync was answered with a synthetic 503 and does not prove a completed upload.
  The existing contact-flow diagnostic separately verified real sync writes and replay behaviour.
- `worker-qa.json` describes the real production worker, old-cache removal, account switching and
  poisoned-cache tests. Synthetic session cookies were used; real Google OAuth was not exercised.
- Fixture photo requests were intercepted for deterministic layout. Photo hosting and availability
  remain the owner's responsibility; failed images fall back to initials and send no referrer.
- Top-level `/people` may serve its public client shell offline. Private data and server-rendered
  card/private pages remain unavailable; uncached build assets may leave that shell unstyled.
- Raw synthetic session cookies and retained fixture state stayed in OS temporary storage and are
  not committed. Screenshots and reports contain synthetic data only.

The worktree's ignored local environment is a disposable verification environment; no provider keys
were copied from the original checkout. Use normal deployment environment configuration when this
branch is eventually approved for deployment. Uploads and historical public event links remain deferred.
