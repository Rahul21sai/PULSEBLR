# Clickable Events and People workspace — 29 October 2026

Rahul requested a clickable redesign concept and rollout plan first. This concept proposes a more
interactive PulseBLR using its existing event/card/person/follow-up capabilities. Rahul clarified
that Events and People must be combined in one interface: an event feed beside a private People
panel on desktop, stacked sections of the same page on mobile. It uses explicitly labelled sample
events and sample people with local-only demo state, not the real app's contacts or events.

Open `index.html` directly or the local concept preview at http://localhost:3217/. The existing app
is separate at http://localhost:3207/people. No product routes or backend dependencies were added.

Try these interactions:

1. Explore: browse sample events while People remains visible beside the feed. Select an event to
   update the private sample People panel and capture context without leaving the page.
2. Event context: expand event detail inline, then select All events to reset People/capture scope.
   Event browsing stays available and its filters are retained.
3. People: choose Recent, Follow-ups or Met again, search within the selected context, and expand an
   encounter history. Choose All events in the context selector, or Clear selection, to see people
   across events without replacing the event feed.
4. My card and capture: switch between independent Base and Example event introductions, review an
   example exchange, then use Scan or My card again. Dialogs return to the shared workspace.
5. Follow-up: confirm completion of the example action and observe its feedback. No message or
   mutual save occurs.
6. Mobile: use Events and People in-page anchors to move between stacked sections. Both remain on
   the same page with their selection and filters; there are no exclusive Home/People/Event modes.

Selecting or expanding an event does not create a folder, change tracker status or save a person.
The eventual implementation keeps People as an authenticated client overlay: private encounters
never enter public event HTML, metadata, feed responses or caches. No public attendees are proposed.
Photo upload remains deferred, and no new dependency or storage service is introduced.

The implementation rollout, API contracts, source-confirmed Tracker summary gap, design decisions,
alternatives and success-measurement limits are in
`docs/superpowers/specs/2026-10-29-people-engagement-ui-design.md`. Rollout first reconciles legacy
Tracker summaries with Contacts/Persons, then composes the shared workspace from existing filters,
components and APIs. This document proposes production changes; it does not claim they have shipped.

Reference evidence: public ElevenLabs and Hobnob pages fetched through Exa after local browser
discovery reported browser use disabled in Work settings. The ElevenLabs result exposes product
categories, playable voice-preview controls and product examples. The Hobnob base and explicit event
results preserve the distinction measured during the earlier signed-in parity pass. No reference
account was changed. Fresh signed-in backend behaviour and animation behaviour were not inspected.

The concept requires no external assets, requests, storage or installed library. Validation in this
session is limited to script syntax and source inspection. Browser control is disabled, so actual
keyboard/focus behaviour, rendered mobile overflow, contrast and animation timing must be exercised
after enabling browser use in Work settings. Source checks are not presented as rendered QA.

`source-checks.json` records 13 passing checks against the combined workspace revision: script
syntax, unique IDs, literal DOM references, the co-located default event/People sections, same-page
anchors, matching capture/context choices and absence of network/storage calls. Independent source
review found a dialog-return focus handoff after list replacement; capture and completion now map
return focus to the retained person or stable People panel. The revised preview returned HTTP 200
with both workspace sections and `connect-src 'none'`. It serves only the concept HTML, not a
workspace directory. These are source/HTTP checks, not rendered layout or keyboard measurements.
