# Combined Events and People implementation plan

> Execute with the existing feature worktree and scoped parallel workers. Checkboxes describe the
> delivery contract; verification evidence belongs in `docs/verification/combined-workspace/`.

**Goal:** Build the approved combined Explore workspace and review it with real public events and
isolated captures before Rahul approves any merge to main.

**Architecture:** Compose the existing feed and private People client component. Keep event and
relationship API responses separate, preserve each query namespace, and reuse the capture spine.
**Stack:** Existing Next.js 16.3.4, React, TypeScript, MongoDB and current QR/outbox libraries.
**Spec:** `docs/superpowers/specs/2026-10-29-people-engagement-ui-design.md`.

## Constraints and review focus

- Work on `codex/hobnob-people`; no main merge, origin push, dependency or new provider.
- Real source Event data is read-only. Copy only public scraped engineering events to the guarded
  isolated preview database. User selected isolated test captures, not a private People copy.
- Both sections stay mounted; People failures cannot erase Events. Private rows load only after
  authenticated client hydration, never in public event HTML/cache/metadata.
- Event selection changes `people.eventId`, preserves feed filters, creates no folder and never
  changes the owner's published card. Invalid selection must not silently become All People.
- Explicit capture preparation must not adopt another event's or unrelated manual folder. Replays,
  network loss, account change and rapid context change need bounded recovery.
- Migration overlap, merged identity, no-event captures, deleted events and foreign users must not
  inflate Tracker counts or move a capture into the wrong scope.
- Mobile People access must not trigger an endless auto-pagination loop above the panel.

## Task 1: Reusable private People panel

Owner: workspace_people. Files: `app/people/page.tsx`, `app/components/people/PeopleWorkspace.tsx`,
`lib/people/workspace-query.ts`, focused pure tests.

Interface: `PeopleWorkspace({embedded?,eventContext?:{id,title}|null,onClearEvent?,returnTo?})`.
Embedded URL keys use `people.`; APIs retain their current names. Export
`readWorkspacePeopleParams`, `mergeWorkspacePeopleParams`, `preserveWorkspacePeopleParams`.

- [x] Extract current owner without duplicating navigation or losing standalone /people features.
- [x] Pin URL namespace preservation and cleared/stale selection regressions, observe RED/GREEN.
- [x] Preserve request cancellation/user fences and scoped summary vs cross-event history wording.

## Task 2: Canonical Tracker relationship summary

Owner: tracker_relationships. Files: Tracker route/client, relationship service/reducer/tests,
minimal exports of existing tombstone and migration helpers; digest link.

Interface: existing GET entries plus `relationships:{peopleCount,events:{[eventId]:{peopleCount,folderId}}}`.
Use existing overdue endpoint and source-specific completion bodies. Contextual links use
`/?people.eventId=<id>#workspace-people`.

- [x] Verify canonical counts, weak aliases and migration overlap with meaningful pure regressions.
- [x] Batch owned reads, visible tracked-event scope, durable People/Scan links and privacy headers.
- [x] Verify new Contact capture, replay, foreign user and legacy reminder completion via guarded APIs.

## Task 3: Shared workspace and contextual capture

Owner: root. Files: Home/Nav/shared header, workspace event wrapper, WorkspaceCapture,
`/api/folders/for-event`, existing folder service, pure scope/folder helpers and focused tests.

- [x] Pin selected-event and strict folder collision decisions before implementing the helpers.
- [x] Add explicit, idempotent folder preparation; auth first, validate second, DB third.
- [x] Compose real feed beside People, inline event details, same-page anchors, clear selection,
  responsive filters and explicit pagination. Keep ranking and section-precedence helpers.
- [x] Preserve namespaced URLs and return paths, including copied URLs and cleared selections.
- [x] Reuse shared navigation/header, card and scanner controls, and existing design tokens.

## Task 4: Real data and final verification

Owner: real_preview_data for public importer/provenance; root for central flow/visual verification.

- [x] Guard source/destination separation; import current public scraped events with insert-only
  upserts. Never copy source accounts, contacts, private notes or credentials.
- [x] Verify select event → prepare capture → save → People → follow-up → Tracker with dedicated
  synthetic actors tied to actual event IDs; retain the local-review account for Rahul.
- [x] Check mobile/desktop, keyboard, reduced motion, errors/offline and account isolation.
- [x] Run full unit/lint/type checks and production build sequentially where generated types or
  memory create dependencies. Independent final source review and fix meaningful findings.
- [x] Update architecture/design owners and verification HTML; commit only explicit feature paths.
- [x] Leave the real local app running and provide the approval-ready URL; do not merge main.
