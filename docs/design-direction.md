# PulseBLR — design direction

Binding on every UI change. Four agents work from this so the app reads as one product rather
than four dialects. **Where this document and a component disagree, this document wins; where this
document and `app/globals.css`'s four settled rules disagree, globals.css wins.**

## Bengaluru event pass, 15 December 2026

Lead with the event, including its organizer, local time, location and cost. A
separate city guide or an extra stats row would push the decision off a phone.
Use a single event pass with a perforated edge between the details and artwork.
Let readers jump straight to another featured event by title. Keep the existing
six-event preview for guests, with a direct link to /events. Members start in grid view and can share a
schedule view with `?view=rail`.

```
Desktop    City and upcoming count             Companies and ranking
           Pick and topic    |  Organizer poster or Bengaluru print
           Title and facts   |
           View event, Save  |
           Pick by title                       Previous / Next
           Calendar, filters and event grid

Phone      Event title, facts, actions
           Artwork and swipe controls
           One column of events with Save above the artwork
```

Keep Newsreader for featured titles and Plus Jakarta Sans for the app.
Align text to the left. Use midnight #0B0D0E, fog #EFF5F1 and jade #A5E8BF
for dark mode. Daylight pairs #F4F7F5 with #12251E and deep jade #096244.
Keep the selected theme on the device. Apply depth only to artwork under a
fine pointer. Do not move the actions or require hover to read event facts.
Review at 320, 390, 768 and desktop widths in both themes, with keyboard
navigation, reduced motion and long titles.

Keep the featured arrows centered in their circles using SVG paths with a
shared midpoint. Check both directions after a font change. At 1024 px the
filter panel leaves room for two event cards. Three fit from 1200 px.
Open a detail page from a guest preview and from a grid card. Confirm that
the venue, price and registration state agree across both views. Keep the
Register and Save actions in reach when the detail page stacks on phones.

## Midnight Jade design review, 14 December 2026

A charcoal canvas holds one featured Bengaluru edition at a time. Keep dates,
venue, price and actions on a stable plane. Show organizer artwork when available
and use the Bengaluru print with an IST date imprint as the fallback. The artwork
uses pointer depth on hover-capable fine pointers. A static poster, immediate
controls and native scrolling support touch and reduced motion.

Use Newsreader for featured titles and Plus Jakarta Sans for filters, navigation
and operational data. Give controls a visible focus ring. The toolbar exposes
date, format, price, flagship and full filters. Preserve separate bookmarks and
registration, month and agenda scope, contact drafts and the admin guard.
The shared palette in `app/globals.css` also governs the offline screen,
launcher artwork and the Android shell. Earlier palette notes are historical.

## Signed-in discovery, 16 December 2026

Keep Home (the member feed at `/`) and Events (the directory at `/events`)
visible in both navigation bars. When someone opens a directory result,
the Events tab and the detail page’s Back link return to the same page and
filters. From other sources Back returns to the original list, while Events
always opens the directory.

## Guest event discovery, 15 December 2026

Show up to six upcoming Bengaluru tech events on the landing page. Give Spotlight
picks priority and prefer different organisers before repeating a series. Link to
the complete public catalogue at `/events`. The directory supports text search,
date, category, area, company, format, free and flagship filters. Use the same
public, tech-only scope for results and filter options.

Use consistent visitor navigation on the homepage, directory, event details,
companies, digest and topics. Guests can browse, share, add a calendar file and
register with the organiser. Require sign-in for the personal calendar, saving,
following, People and profile management. Preserve the listing and selected
filters when returning from event details or signing in to save an event.

## Quick Tracker removal, 29 November 2026

The Save control toggles an ordinary bookmark on discovery, calendar and event
detail. A checked control offers **Unsave**, and an unsuccessful request keeps the
event saved. If a Tracker entry contains notes, connections or a later status,
keep that record and offer **Open Tracker** instead of deleting it from the feed.

## Curated member discovery, 29 November 2026

Put **Add event** in the signed-in Events heading, above the fold on a phone. It
opens the existing form: private events stay private, community submissions go
to review, and admins can publish directly. Place the public **Added by hand**
shelf above the week navigator; retain editorial Spotlight and the two-card
public preview. Hide curated shelves when the reader searches, sets content
filters or explicitly sorts by newest or soonest.

On the default connections ranking, give a small boost to published manual
listings and to organizer sources with recorded review evidence. A company
name in a title does not qualify. Keep personal relevance primary in **For you**.
Exclude marked cancelled/postponed or explicitly off-city public tech listings;
do not guess from ambiguous venue/title text. Suppress only confident copies in
the ranked landing layout, not distinct occurrences or the event detail URLs.

## Admin dashboard, 29 November 2026

At `/admin`, lead with the decisions the operator can act on today. Open a pending
submission, a possible duplicate or a source needing review in its corresponding queue.
Keep section links bookmarkable and preserve the requested section through sign-in.
Desktop uses a section rail. Phones use a labeled section selector and an admin-only
shortcut near the top of Settings.

Label figures with their scope. Show upcoming public tech events separately from recent
additions. Show the last scheduled scrape and digest runs alongside their times in IST.
Distinguish the email provider accepting a message from the daily job completing.
Keep a failed data request visibly distinct from a zero count.

## People and card exchange, 29 November 2026

On `/people`, put the directory count beside the heading. Keep **Scan a card** and
**Exchange cards** in reach at the top. **More actions** holds manual entry, folder
management, selection and CSV export. Keep search and sort visible. Group event, folder,
company, tag and relationship filters under **Filters**, and show active filters with the results.

A contact row shows the person's name, their role or company when known, and where you met.
Open the name to visit their profile or expand the row to recall notes and recent interactions.

**Scan a card** opens LinkedIn QR and business-card capture with the selected event. The person
doing the scanning reviews the fields before saving. The saved-contact screen offers **Share my
card back** alongside the option to scan another person.

**Exchange cards** opens a separate flow. Show each participant which details their own card
publishes before they share. Use the public event title when one was selected. Opening an
invitation shows the other person's card, and accepting it gives both participants a People entry.

## Discovery and networking design, 28 November 2026

The shared masthead uses deep evergreen with light navigation on warm ivory pages.
Use Newsreader for the city heading, event titles and the name on a networking card.
Use Plus Jakarta Sans for times, prices, labels and controls. Serve the icons from the
app's origin so search, filters and navigation work on networks that block third-party fonts.

Use one filled evergreen button for the primary action in a group. Related actions
have an outline, and a saved event has a checkmark and a visible Unsave action where labels fit. Shared
action buttons and filter chips have at least a 44 px touch height. Preserve the visible
keyboard focus ring across the masthead, cards and dialogs.

On a phone, put the featured event's full title, local time, locality, price and Save
above its poster. On a wide screen, give the city summary and the two event cards a
shared alignment. Draw imagery from the source event. A missing poster gets a date
treatment. A networking card gives the person's name and chosen details priority,
and gives the QR a white quiet zone for scanning.

## Events release candidate, 28 November 2026

The Events opening pairs the city heading and ranking controls with up to two event picks.
On phones, the picks form a swipeable row. Show the time in IST (or “Time TBA”), the full title,
locality, price, any registration status and Save above each poster. Keep Today, This weekend
and Filters within reach. On desktop, place the picks beside the introduction with each poster
above its event details. Keep Add people immediately before My card in the shared header.

Place the link to the event digest below the picks, or after the results when there are no picks.
Signed-out visitors can read the digest there. Keep both schedule and grid views available on
phones. The week strip, filter rail and schedule use the current results. An event featured on
a shelf appears only once in either view.

## Earlier update — main-style Events, 31 October 2026

Rahul's latest screenshots select main's Events presentation while keeping this branch's shared
**Add people** and **My card** actions. Use main at `a7182e1` as the presentation reference for this
pass: its ranking hero, live counts, visible week-ahead and event shelves, desktop filter rail,
event row/grid treatments and feed pagination. This supersedes the compact Events heading,
collapsed Featured/week disclosure and extra per-row action frame from the earlier cleanup below.

The Events page has no inline People panel. Add people remains immediately before My card in the
shared header and opens the existing typed capture flow. Private People remains on `/people`, with
the existing card, event-scoped capture, sign-in return paths and account/data fences retained.
Restoring presentation from main is not a reset of those feature-branch safeguards.

All event counts and week labels come from the current API/filter results. The screenshot's 150
upcoming, 7 happening now and 66 in 7 days are reference data, not values to reproduce. Capture copy
must describe the supported card/LinkedIn QR flow rather than imply conference-ticket QR support.
Fresh desktop/mobile checks must establish this layout; prior screenshots describe earlier versions.
Work stays on `codex/hobnob-people`; main integration still needs Rahul's later approval.

## Earlier update — compact clean Explore, 31 October 2026

This records the preceding cleanup. Its compact Events presentation is superseded by the main-style
selection above; retaining the two header actions and keeping People off the home page still apply.

Rahul's annotated screenshot explicitly removes the inline People area from Explore and places
**Add people** in the shared header immediately before **My card**. This supersedes the 29 October
requirement to keep Events and People mounted together on the home page. Work remains on
`codex/hobnob-people`; merging to main still needs Rahul's later approval.

Explore gives the event feed the full available content width in one column. Keep event search,
time/topic/area filters, ranking, Save, inline event details and explicit Load more. Remove the
People list, its filters and next-action strip from this surface, along with navigation to a removed
home-page People anchor. The shared People destination opens the existing private `/people` page;
an event's People link opens that page with its event filter.

The header Add people action uses the existing typed capture flow. The user chooses an owned
folder/event or the existing explicit no-event option; event-row Scan keeps its event context and
existing confirmation when a folder must be created. Preserve the current page's return path and
filters. Keep Add people and My card readable and reachable on desktop and mobile with 44px actions,
using the existing tokens and shared navigation owner.

This is a presentation change. Private People, card identity, encounter snapshots, follow-ups and
Tracker relationships retain their current owners and privacy boundaries. No backend, dependency,
model, data deletion or production change is introduced. New rendered checks are required for this
layout; measurements and results recorded below describe the earlier layout.

## Earlier accepted update — combined Explore, 29 October 2026

The following records the earlier layout and its measured evidence. Its side-by-side/stacked People
presentation is superseded by the 31 October update above; its unrelated design and data rules remain.

Rahul approved building the combined Events + People concept on the feature branch, with main
integration held for later approval. The event feed and private People panel now share one Explore
page: two columns on wide screens and stacked, anchor-linked sections on mobile. Search, ranking,
event details, selected-event capture, private recall, advanced filters and next actions remain
connected. Existing card, scanner and full person screens remain focused drill-downs with return
paths; they are not replacement primary modes for event discovery.

The compact introductory heading replaces the older tall hero. Event rows retain their existing
facts and Save action, with a shared contextual action frame and inline details. The existing white,
paper, ink and canopy palette and semantic fonts stay in use. No numerical relationship score,
invented usage claims, automatic public attendee list or decorative perpetual animation is added.

Featured/week content is a disclosure. When closed, its featured IDs stay in the main ranking;
when open, visible section precedence avoids duplicate events. Explicit Load more keeps the mobile
People anchor stable instead of repeatedly adding rows above it. Shared chrome reserves 102px for
the event controls, including a painted 44px Filters target; feed/sticky offsets use the same token.
Acceptance evidence lives in `docs/verification/combined-workspace/`.

At 390×844, the final real-data review places the first event title at y=672–722, above the bottom
navigation at y=782. The workspace heading shares the global My card action rather than repeating
it, and the selected context remains in People and the event frame instead of another mobile
caption row. Compact spacing keeps the setup prompt available with painted 44px actions.

---

## What this product is

A Bengaluru engineer, on a phone, deciding **"is this event worth my evening and my commute"** —
and afterwards, **"who did I meet there."** Not a listings site. The competitor gives aggregated
Luma and Meetup listings away free; the two things nobody else has are the **connection score** and
the **people you met**. The design's job is to make those two things feel like the product.

Audience: 22–35, technical, impatient, one-handed, often standing in a venue with bad signal.

---

## What stays. Do not rebuild these.

`app/globals.css`'s four rules are settled and correct, and each is documented with the failure it
prevents:

1. **Tracking is a function of size** — `.t-display` −0.035em, `.t-body` −0.008em.
2. **Elevation is a ring plus a lift**, never one blur. A single diffuse shadow reads as fog.
3. **Hairlines are alpha**, never solid grey — a solid border reads as two different weights
   depending on what it sits on.
4. **One accent, rationed.** `--blue` means "you can act on this" and is never decoration.

Also settled: `--ease: cubic-bezier(0.32, 0.72, 0, 1)` everywhere, `.pressable` not hover-lift
(most of this app is a phone), and `prefers-reduced-motion` as a real kill-switch.

---

## The problem this pass exists to fix

**The system's premise is "covers are the only colour" and 40% of the first page has no cover.**
Measured. So the feed's visual identity is, in practice, whatever the fallback does — and the
fallback is a letter in a pale wash. A letter carries no information, so the page reads flat and
undesigned exactly where it matters most.

**And the stated signature is not delivered.** CLAUDE.md: *"The signature element is the connection
meter… the app's one signal that Luma and Meetup cannot show."* It renders as three small bars,
unlabelled. The product's whole thesis is invisible.

---

## Spend the boldness in ONE place: the connection meter

Everything else stays quiet. The meter is the memorable object, and it earns it because it is the
only thing here no competitor can show.

It must read as a **judgement with a reason**, not a gauge. `lib/events/score-reason.ts` already
produces the clauses, measured from the scorer itself so they cannot drift — use it.

Two constraints from CLAUDE.md that are not negotiable:
- **Never print the number.** The score is a ranking signal, not a measurement, and "83" implies a
  precision it does not have. This was already removed once from a tooltip.
- The reason must come from `score-reason.ts`. A restated copy is exactly how `/events/[id]`'s old
  panel drifted behind `FUNNEL_PATTERN` and explained a coaching advert without mentioning its
  penalty. **FOUR entries, not eight** — `demo class`, `trial class`, `placement`, `\d+% off`. An
  earlier version of this document said eight; `lib/events/score-reason.ts` and
  `tests/score-reason.test.ts` both say four, and they are the source. The number does not change the
  lesson, but a document that invents a figure is the thing this repo has already been bitten by
  twice.

---

## The card: date-forward, because the fallback should carry information

When there is no cover, show **the date**, set in the display face, in the category tint — not a
monogram. Rationale: the date is the first thing the reader needs, the fallback then carries real
information instead of a letter, and typography becomes an active part of the design rather than a
placeholder. It also gives the feed rhythm without adding colour, because the tint is already
category-derived.

Keep `EventCover`'s existing discipline: a **flat** wash, never a 135° two-tone gradient — a
saturated diagonal made every fallback shout louder than the real photographs beside it.

**Category colour is structural, never a fill.** It may tint a date block or carry a thin spine. It
may not become a badge, a chip background, or a gradient. `--blue` remains the only accent that
means "act on this".

---

## Three patterns to remove, because they read as generated

These are named defaults, and the app currently uses two of them heavily:

1. **Tracked-out ALL-CAPS labels.** `.t-label` at +0.055em is the app's eyebrow pattern and it
   appears above content that does not need announcing. Sentence case, or delete the label — most of
   them describe what the content below already says.

   **This is a LAYOUT defect as much as a stylistic one, and that is the stronger argument.**
   Measured: the following shelf's heading set **243px in uppercase where 13px sentence case sets
   ~170px**, and with `shrink-0` on both heading and caption, 433px sat in a 358px column — the home
   page scrolled sideways at 390px. A +0.055em uppercase label on a phone column is a liability, not
   a taste question.

   **AND THIS DOCUMENT PREVIOUSLY CONTRADICTED ITSELF HERE.** `globals.css` bakes
   `text-transform: uppercase` into `.t-label`, so ~175 call sites cannot drop the caps without also
   abandoning the tracking — this document told every agent to remove a pattern only the owner of
   `globals.css` can actually remove, and the precedence rule at the top did not resolve it because
   the caps are not one of the four settled rules, they are an implementation detail of a type-scale
   entry. **Resolution: the token gets split by whoever owns `globals.css`** (`.t-label` sentence
   case, `.t-label-caps` for anything that genuinely wants caps). Until that lands, replace the class
   at your own call sites and report it — do not add a competing token.
2. **Middle-dot meta strings** (`in person · 40 going · food`). Used everywhere. Keep at most one
   per surface, where the sequence genuinely is a list of equals; otherwise give the two facts that
   matter room and drop the rest.
3. **`→` appended to link and button text.** A button says what happens; an arrow is decoration.

Also: no numbered markers (01 / 02 / 03) unless the content really is a sequence.

---

## Copy rules

- Active voice, sentence case, plain verbs. A button names what happens: **Save**, not Submit — and
  the toast then says **Saved**, the same word.
- **An empty screen is an invitation, not a mood.** Say what to do next.
- **A failure states what happened and what to do**, in the interface's voice. Never a confident
  factual claim on a failed fetch — the calendar rendering "No events this month" for a 500 is the
  pattern this app has already been burned by.
- Name things as the user understands them. "People you've met", not "Contacts collection".

---

## Density and hierarchy

- **Two levels of emphasis per card, not four.** The current cards give roughly equal weight to
  title, time, venue, pills, meter and save button, which is why they read as a wall.
- Line length under 80 characters.
- 44px hit areas, painted size unchanged. `TAP_44` / `TAP_44_SQUARE` in
  `app/components/scan/ContactFields.tsx` are the idiom for an **inline** control — **and read its
  warning first**: a 44px overlay on a smaller control overhangs `(44 − h) / 2` per side, so two
  neighbours contest the band and the later one in the DOM wins the tap. Adjacent controls need
  `44 − h` between them, not half. Measured on `/people`: 25.3px chips inside a 44px band overhang
  9.4px per side against `gap-y-2`'s 8px, so two chip rows genuinely stole each other's taps.

  **THE OVERLAY IS THE WRONG TOOL FOR A FULL-WIDTH BLOCK, and this document said otherwise.** A band
  on a 100%-width row can only grow vertically, so it overhangs into the rows above and below with no
  horizontal escape — it converts one small target into three overlapping ones. For those, **paint the
  height** (`min-h-11`). Found on a thin person card — a LinkedIn QR with no role or employer, which
  is the commonest capture — painting 40px.
- Skeletons, never spinners. `.skeleton` and `Skeleton` already exist.
- Reserve image space with a fixed aspect-ratio box so the feed does not reflow as covers land.

---

## Motion

One orchestrated moment beats scattered effects. Fade-and-slide-up on every section, and a hover
transition on every card, are the generic default.

Motion that answers a user action — opening, expanding, confirming, saving — is always welcome
because it shows what changed. Motion nobody asked for is decoration. One curve, one duration.

---

## How to see your work, since there is no dev server

A stream this session built a **static harness** and it caught a bug that computation missed. Reuse
the technique: serve a plain HTML file on a high port with `python -m http.server`, containing the
**verbatim class strings** from the real components, styled by **this project's own `globals.css`
compiled through the installed `@tailwindcss/postcss`** — swap its `@import` line, never copy the
file. Probe it in a browser at 390×844 and 1440×900.

**PUT THE HARNESS OUTSIDE THE REPO.** An untracked `.harness/` was wiped twice by sibling agents'
working trees, and `.playwright-mcp/` once. Build it in a temp directory with a `node_modules`
junction back to this checkout — `@import "tailwindcss"` then resolves — and delete it when done.

**DO NOT HARDCODE A TYPEFACE OR A HEX IN THE HARNESS. THIS DOCUMENT USED TO SAY "with the same Inter
faces" AND THAT INSTRUCTION BROKE A MEASUREMENT MID-SESSION.** The display face changed to Familjen
Grotesk behind `--font-display-face` while agents were running, so a harness naming Inter silently
fell back to `system-ui` and then reported that as the app's typography. A face or a colour written
into a probe is the same trap as a dated `npm audit` claim in a document: it is a snapshot presented
as a fact. **Read the resolved value off the page instead** — `getComputedStyle` for a token, and
compute contrast from the resolved colour rather than from a hex you typed.

One more parser trap, found the same way: Chrome resolves `color-mix()` to
`color(srgb r g b)` with 0–1 floats, **not** `rgb()` 0–255. A contrast probe that assumes `rgb()`
returns exactly `1.00` for every pair — a parser bug that reads as a clean result.

It measures **components in isolation, not the assembled page.** Say which of your numbers are
measured in the harness and which are computed from the source. Never present a computed figure as a
measured one. Delete the harness before reporting.

---

## The quality floor, unannounced

Responsive to 390px. Visible keyboard focus. Reduced motion respected. Contrast that passes at the
sizes actually used. No horizontal scroll on the page body — only a table, a diagram or a shelf may
scroll, each in its own container.

---

## Chanel's rule

Before you finish, take one thing off. If two elements are competing for the same attention on a
screen, one of them is decoration.
