# PulseBLR Events and People presentation

## Current decision — main-style Events with header actions, 31 October 2026

Status: approved by Rahul's latest two screenshots and request to make Events similar to main while
keeping this branch's Add people and My card actions. Main at `a7182e1` is the presentation reference
for this pass. Implementation stays on `codex/hobnob-people`; main is not changed or merged by this
request, and integration still needs his later approval.

Reuse main's event hero and ranking proposition, live event counts, visible week-ahead and event
shelves, desktop filter rail, ordinary row/grid rendering and feed pagination. The compact heading,
collapsed Featured/week presentation and extra per-row People/Scan frame from the previous cleanup
are superseded. Mobile retains the existing filter-sheet owner and usable shared navigation.

Keep Add people immediately before My card in the shared header. Add people uses the existing typed
capture flow with an owned event/folder or explicit no-event choice. People stays on the private
`/people` route; the inline home People panel remains removed. Existing focused card, People,
Tracker and event capture paths keep their scope and confirmation behavior. Sign-in must retain
typed mode, event scope and nested return filters through the unchanged callback guard.

Current acceptance contract:

- The Events presentation follows main's hierarchy and visible event sections, with the two header
  actions retained on desktop and mobile.
- Event counts and week labels come from current API/filter data; the screenshot's example numbers
  are never hard-coded. Capture wording reflects supported card/LinkedIn QR payloads.
- Explore makes no sidebar Person list/facet/next-action requests and mounts no inline People area.
- Existing account/request fences, scoped APIs, visibility, auth-before-validation, stable identity,
  encounter snapshots and explicit folder preparation remain intact.
- Header actions, event filtering, People navigation and capture return paths require fresh rendered
  desktop/mobile verification. Earlier checks do not prove this presentation passes.

This changes presentation over the existing backend. It adds no dependency, model, storage service
or data deletion; photo URLs remain the first version. No source private People data is copied and
no push, merge or deployment is authorized.

## Historical decision — compact clean Explore, 31 October 2026

The following records the prior cleanup and is superseded where its Events layout differs from the
main-style decision above. Its shared header placement and independent privacy/capture rules remain.

Status: approved by Rahul's annotated screenshot request to remove inline People area 1 and add
**Add people** at header position 2, immediately before **My card**. This supersedes the 29 October
always-mounted combined Explore layout described below. Implementation stays on
`codex/hobnob-people`; main integration still needs his later approval.

Explore becomes an events-focused single column using the full available content width. The private
People list, its filters and next-action strip are removed from the home page. Keep the existing
event discovery controls, ranking, Save, inline detail and explicit pagination. The existing private
`/people` page remains the People destination and retains its filters, recall, encounter history and
follow-up actions through the same owner and APIs.

Shared navigation places Add people before My card on desktop and mobile. Add people opens the
existing typed scanner, retaining the explicit owned folder/event or no-event choice and an
appropriate return path. Event-row Scan retains that event's context and existing folder preparation
confirmation. Event People links open `/people` with the ordinary `eventId` filter rather than a
removed home-page anchor. Browsing an event still creates no folder or capture.

Current acceptance contract:

- Explore renders the real event feed without an inline People panel or sidebar People queries.
- The header Add people action opens typed capture and preserves the current page's return path
  and relevant filters; My card stays available beside it.
- People navigation opens the existing People page; an event-scoped People link shows only the
  signed-in user's encounters for that event.
- Contextual scanning uses an owned event folder or asks before creating one. The global typed
  flow keeps the explicit event/folder or no-event choice.
- Desktop and mobile remain clean, usable with a keyboard and free of horizontal overflow. Shared
  header actions meet the existing 44px target requirement and reuse the shared navigation owner.
- Existing ownership, auth-before-validation, visibility, no-store, stable identity and encounter
  snapshot contracts remain intact. Public event responses do not join private People.

This change adds no backend, dependency, storage service or model and deletes no data. Photo URLs
remain the first version. No source private People data is copied, and no push, merge or deployment
is authorized by this layout request. New checks must verify this presentation; prior combined-layout
results and the earlier 31 October loading findings do not establish that it passes.

## Historical design and evidence — 29 October 2026

The remainder records the earlier combined-workspace proposal, implementation and evidence. Its
layout and home-anchor requirements are historical where they conflict with the current decision
above; its independent privacy and capture constraints continue to apply.

Historical status: approved for feature-branch implementation by Rahul on 29 October 2026, following the
clickable concept and clarification that Events and People share one interface. Work stays on
`codex/hobnob-people`; merging to main requires his later approval. Review uses real public events
copied to the isolated preview database and labelled test captures, without copying existing source
People data or changing the original database.

Concept: `docs/verification/people-ui-concept-2026-10-29/index.html`.

## What the review established

Public pages were fetched on 29 October using the Exa fallback after first-party browser discovery
reported that local browser use is disabled in Work settings. This is a public-content inspection,
not a fresh signed-in walkthrough, animation measurement or browser interaction test.

- https://elevenlabs.io/ places playable voice-preview controls, product categories and product
  examples near its main proposition. The useful pattern for PulseBLR is a small experience of the
  product before asking someone to understand a feature list. Its exact transitions, responsive
  composition and timing were not verified in a browser this pass.
- https://gethobnob.vercel.app/ describes one card, an event-specific face/bio and a directory filed
  by event. Public base `/u/sai-rahul` and explicit event `?event=pulseblr-parity-test-sai-rahul`
  fetched separately; only the explicit event response included the parity-test bio.
- The signed-in Hobnob observations and local PulseBLR functionality are recorded in
  `docs/verification/hobnob-parity/comparison.md`. Their evidence boundaries still apply. No reference
  profile, event, contact or account setting was changed in this pass.

PulseBLR already has card editing, base/event QR selection, anonymous vCard download, reviewed
authenticated capture, event-free saving, reciprocal QR display, immutable encounter snapshots,
stable public profile identity, search, merge review and follow-up actions. These are existing
capabilities to expose, not a new backend to build. Photo URLs remain the approved first version.

## The product decision

Make Explore one shared workspace for discovering Events and remembering People. On desktop, the
event feed sits beside a private People panel. Selecting an event updates that panel and the capture
context without changing routes or replacing the event feed. On mobile, Events and People are
stacked sections of the same page, reached by in-page anchors. Neither section becomes an exclusive
screen. People stays a private relationship memory, not a public attendee directory.

Useful state and clear transitions should make the app feel alive; an animation layer alone will
not improve the capture-to-follow-up loop. Usage improvements are hypotheses to measure, not
promised lift.

The sequence to communicate is:

```text
Discover an event -> choose/confirm it -> prepare or show a card -> capture a person
                  -> remember the event and conversation -> follow up -> return next time
```

## The shared Explore workspace

The main page presents the event feed and People together from the outset. It has no exclusive
Home, People or Event modes. Event details may expand inline; the full event route remains available
for existing shared links, rather than being required to reach the contextual People panel.

- **Events remain browseable.** Reuse the existing event search, time/topic/area filters, ranking
  and pagination. Selecting a row highlights it and scopes the People panel to that event; it does
  not discard the feed's filters or scroll position.
- **People follows the selected event.** Its heading names the context, its rows show only the
  signed-in user's encounters there, and capture offers that event as context. Selecting another
  event updates those elements in place. Loading, no encounters and failed loading remain distinct.
- **All events resets the shared event scope.** It restores the user's people across events and
  clears the event preselection for capture, while retaining event-feed filters. Capture then asks
  for an owned folder/event or the existing explicit no-event choice; All events is not a folder.
- **People search is available alongside event browsing.** Search and Recent / Follow-ups / Met
  again presets operate within the visible context. An optional Search all people action explicitly
  clears the event scope; it never silently replaces the event feed with a separate People screen.
- **Mobile keeps both sections mounted and reachable.** Events and People anchors scroll within
  the same document, preserve filters and selection, and use clear headings and focus targets.
  Event selection updates the People section; a contextual link can scroll to it without hiding
  Events. Keep the feed early and avoid a tall walkthrough above it.
- **Dialogs complete actions without changing the workspace.** My card retains the base/event
  selector; capture retains review, save/queued feedback, Scan next and Show my code; follow-up
  completion retains confirmation. Closing a dialog returns focus to its trigger and preserves the
  selected event. Selecting an event never publishes or changes the chosen card introduction.

One interface does not merge the data or privacy boundaries. The event surface must still render
without relationship data. The private People panel is a client overlay that uses the existing
authenticated, user-scoped People APIs; no Person lookup enters public event HTML, metadata, feed
payloads or cache entries. A People failure must leave discovery usable. Signed-out visitors can
browse events and see an invitation to sign in where the private panel belongs.

Selecting or expanding an event must not create a folder, save a person, or change tracker status.
Contextual capture resolves an existing owned folder through the tracker/folder flow, or asks the
user to explicitly confirm the existing action that creates one. Preserve the current explicit
Confirmed/Attended bridge. No automatic reciprocal save or public attendee list is introduced.

## Existing surfaces and contracts

| Surface | Proposed placement | Existing owner/contract |
| --- | --- | --- |
| Shared navigation | Explore opens the combined Events/People workspace; mobile Events and People controls are in-page anchors. Preserve Calendar, Tracker and Settings access. My card is a quick action. | `app/components/NavBar.tsx` owns all destination definitions. Shared header work must also reach Home's current handwritten mobile header and `AppShell`, rather than add another nav. |
| Explore, signed out | Browse the event feed beside a sign-in invitation for private People; any illustrative interaction is visibly marked demo. | Existing discovery/filter owner in `app/page.tsx`; no private relationship request or invented live result. |
| Explore, signed in | Event feed beside private People, with one contextual next action: overdue follow-up first, then recent encounter, then first capture. | Existing owned People and pending-follow-up APIs; failure is not zero. No additional tall shelf above ranked events. |
| Selected event / inline detail | Update People you met here and contextual Scan in place. Keep the feed visible; All events clears this scope. | Client island reads `/api/people?eventId=<id>` with existing pagination; public event HTML and metadata carry no private people. The full event route can reuse a bounded preview. |
| Tracker | Durable View people / Scan links on Confirmed and Attended entries, and a correct relationship summary. | Current folder-creation bridge plus canonical Person/Interaction queries. Never pass an event ID as a folder ID. |
| Private People panel | Action-first Recent / Follow-ups / Met again presets, encounter expansion, search and contextual filters beside event browsing. | Reuse the existing People components and URL-backed filters, list, facets and export. Advanced company/tag filters remain available in a sheet on mobile. Existing `/people` links remain supported; they are not the primary combined-workspace interaction. |
| After saving | Keep Scan next fast; make View person / People from this event and Show my code discoverable. | Existing save result, outbox and reciprocal exchange; queued is distinct from server-confirmed saved. |
| Digest | Add a direct Open follow-ups link alongside the existing event/tracker destinations. | Existing consent and weekly/daily settings; no new messages or mail sent by this design work. |

## A data gap to fix before visual polish

Source inspection found that `app/tracker/page.tsx` derives its People met statistic and due-follow-up
strip from `TrackerEntry.connections[]` alone. New card/QR captures are Contacts attached to Persons,
so they can be absent from those Tracker summaries. This is a source-confirmed mismatch, not a
newly measured signed-in runtime failure this pass.

The implementation must use the existing scoped relationship services and retain migration overlap
suppression. A Person count means distinct canonical people, not summed captures. Event-specific
counts must restrict to the tracked event set; a global People total must not be labelled as people
met at tracked events. Extend the existing private Tracker read contract with a bounded batch join
if needed; do not issue a People request per row or create a parallel counter definition.

Use `/api/phase6/follow-ups` for genuinely overdue actions, preserving Contact and legacy addressing.
The existing People `followUpDue=true` filter means outstanding scheduled follow-ups, including
future ones. Its preset is called Follow-ups, not Due today. Calendar days remain IST.

The Home relationship CTA also currently links to `/folders`. In the combined workspace it should
target the People section in the same page, with Folders retained inside the People flow; existing
`/people` deep links remain supported. Home's current badge-scanning wording should be corrected to
supported card/LinkedIn QR capture; conference tickets do not generally contain contact data.

## Visual direction and motion

The concept borrows ElevenLabs' product-demonstration pattern and restrained hierarchy. It retains
PulseBLR's own identity and existing token source: paper `#FAF9F5`, surface `#FFFFFF`, ink `#121417`,
canopy action `#12513C`, and the current secondary-ink/rule tokens. These are source values, not
fresh browser measurements. Plus Jakarta Sans remains the product voice and Newsreader remains for
city content; the standalone concept may fall back to local system fonts. No new font/dependency.

- Spacious desktop composition with the event feed and People panel visible together, left-aligned
  controls and a compact mobile hierarchy. The first event result must appear early; adding another
  full-screen hero is rejected. A compact explanation can introduce the shared context without
  replacing the feed. The concept uses explicitly labelled sample events and sample people; its
  example feed illustrates selection rather than claiming the complete live ranking.
- The event-to-People context change is the memorable interaction. No identical card grid for every
  section, animated statistics, auto-playing media, cursor trails or perpetual particle field.
- User actions drive 160–240ms opacity/transform feedback using the existing easing curve. Event
  selection updates the People context; presets change the visible people; expanding a row reveals
  its history; a confirmed action updates its own state. No whole-screen filter fade that hides the
  results and no transition that swaps Events for People.
- Card selection in the concept demonstrates independent base/event introductions. It never changes
  another event link or implies an automatic publication to a real account.
- Honour `prefers-reduced-motion` by removing nonessential transitions. Keyboard operation, focus
  return from dialogs, Escape, 44px controls and visible focus are required.
- Skeleton/loading, empty, error/retry, queued and saved are distinct. No fabricated people,
  employers, counts or testimonials in the actual app. Concept illustrations are always labelled.

Alternatives considered: separate Home/People/Event screens fragment the requested combined
workflow; a full animated marketing page would delay the event feed; a cosmetic animation sweep
would leave the Tracker data gap; a public social directory would change the product and privacy
model. The recommended direction is one shared workspace with a private People overlay.

## Rollout in reviewable stages

1. **Connect the existing data.** Reconcile Tracker's relationship and follow-up summaries, then
   correct People entry points and persist event-to-People shortcuts. Add a diagnostic with a new card
   capture, legacy overlap, replay, another recipient and a pruned event. No global backfill/delete.
2. **Compose the shared workspace from existing owners.** Keep the ranked Events feed beside a
   private People client overlay on desktop, stacked with in-page anchors on mobile. Reuse event
   and People components, existing filters and APIs. Preserve query URLs, own-dimension-drop facets,
   filters before pagination/export and all existing actions. Do not combine the public and private
   data responses or copy the person-detail implementation.
3. **Wire one explicit event context.** Event selection updates the People panel and capture
   preselection without a route change; All events resets it. Add inline event detail and retain
   existing full event/deep links. Resolve an owned event folder through the tracker/folder flow
   before contextual scanning; confirmation stays explicit and browsing never creates a folder.
   Retain independent base/event card selection, the compact next action and digest return link.
4. **Add interaction feedback.** Implement selection/expansion, dialog focus return, copy/share
   feedback and saved/queued state transitions with CSS and the current React stack. Only successful
   API confirmation may show Saved; failure keeps the edited information recoverable. Neither
   capture nor Show my code writes to the other person's account.
5. **Validate and compare usage.** Verify the complete event-to-capture-to-People-to-follow-up loop
   at mobile and desktop widths, keyboard and reduced motion, slow/offline networks, account swap,
   zero data and errors. Run relevant diagnostics, TypeScript/lint and production build for route
   changes. Capture rendered evidence once browser use is available.

Photo upload remains deferred; the approved external photo-URL version stays in scope. No new
dependency, storage service, websocket service, public attendee data or messaging automation is
required. Update `docs/design-direction.md` and `docs/design-decisions.md` with an
accepted design change in the eventual product-code commit. Do not silently supersede them now.

## How to assess whether the change helps

Use existing records to compare first-capture activation and the share of capturing accounts active
on more than one capture day, with consistent cohorts and IST day keys. Completed follow-up counts
describe stored state; they do not establish completion time or a seven-day conversion rate.
Page impressions, QR opens, clicks and visits are not reliably derivable from User.updatedAt.
Any new funnel instrumentation needs a separate explicit contract; do not invent a success metric
or add a provider as part of this visual pass. No percentage-lift target is claimed in this proposal.

## Acceptance and current evidence limits

The concept is a self-contained illustration with local-only demo state, no API writes, no storage
and no external assets. Every sample event/person and any count derived from those samples is
explicitly labelled illustrative demo data, never a live PulseBLR result. The acceptance path is:

1. Browse visible sample events while the private sample People panel is present beside them.
2. Select an event and observe People and capture context update on the same page. Expand event
   detail inline; return to All events without losing event-feed filters.
3. Use People presets/search, optionally clear context to search all people, and expand an encounter
   without removing event browsing.
4. Open My card, switch the independent base/event introduction, then close back to the workspace.
5. Review and save an example exchange, use Scan next / Show my code, and complete an example
   follow-up with explicit feedback. No real contact or reciprocal save is made.
6. At mobile widths, use Events and People anchors to move between stacked sections of the same
   document; both remain present and keep their state.

The implemented combined workspace is at http://localhost:3207/ and uses the isolated test database.
The original concept remains a separate illustration; the real workspace reads copied public
events and clearly labelled Preview captures. Existing `/people` links still work.

Browser control was unavailable during the concept review. Rahul subsequently authorized local
Playwright QA for implementation verification on 29 October. The real browser flow, keyboard,
mobile layout, reduced motion, offline retry and selection races now have recorded evidence in
`docs/verification/combined-workspace/status.html`. Real Google OAuth and physical-camera checks
remain outside this pass. No push, merge or deployment is part of this review.
