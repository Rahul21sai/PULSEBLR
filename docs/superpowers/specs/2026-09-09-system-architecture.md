# PulseBLR — system architecture

**Date:** 2026-09-09 · **Status:** design · High-level system design for the hybrid product.
Implementation detail lives in the two companion specs (`…hybrid-events-people-architecture-design.md`,
`…events-surface-design.md`).

---

## 0. What we took from the reference brief, and what we did not

The reference brief describes an event **hosting** platform: `Registration`, `Payment`, `TicketType`,
`capacity`, `waitlistEnabled`, check-in, refunds, Razorpay. Those entities only exist if **you own the
event**. It has organisers typing events in, and consequently **no ingestion layer at all**.

PulseBLR does not own events. It discovers them across 423 sources and links out. Its ingestion
pipeline *is* the product's hard part. So the brief is a blueprint for a different business — one with
a payments stack, GST handling and refund liability, competing directly with Luma and Konfhub.

**Core ideas adopted:**

| Idea | Why it fits |
| --- | --- |
| Browse fully without an account; authenticate only to *act* | Already how the app behaves; makes it a shareable, indexable surface |
| URL-driven, shareable filter state | Costs little, fixes the back button, and doubles as distribution |
| Venue / Organizer / Topic as first-class browsable entities | Real SEO surfaces we have none of |
| Onboarding that captures interests → personalised ranking | The only way a 297-event feed feels small enough to act on |
| Saved events → reminders → notifications | The retention loop that does not exist today |
| Organizer self-serve submission behind admin review | Half-built already (`/add-event` + submissions queue) |
| Moderation, reports and an audit log as product features | The operator console we specced |
| SEO discipline: per-page metadata, JSON-LD, sitemap, clean slugs | Cheapest compounding growth lever |

**Rejected:** ticketing, payments, capacity/waitlist, check-in (all imply owning the event) and
PostgreSQL/Prisma (the dedup, geo and text machinery is built on MongoDB; migrating buys nothing).

---

## 1. Context

```
                    ┌──────────────────────────────────────────────┐
   Anonymous  ─────▶│                                              │
   visitor         │                  PulseBLR                    │
                    │   discover events · remember people          │
   Signed-in  ─────▶│                                              │
   professional     └──────────────────────────────────────────────┘
                       │            │             │           │
   Operator   ────────▶│            │             │           │
   (admin)             ▼            ▼             ▼           ▼
                 Event sources   MongoDB      LLM tiers    Resend
                 Luma · Meetup    Atlas       ICA→NVIDIA    email
                 Bevy · District  (bom1)      →Anthropic
                 Devfolio · …                 →keywords
                                                            Google
                                                            OAuth
```

Three actors, and the middle one is the whole business: an anonymous visitor arrives from search or a
shared link, and becomes a signed-in professional at the moment they want to *keep* something — a
saved event, or a person they met.

---

## 2. Containers

```
┌─────────────────────────── Vercel · region bom1 ───────────────────────────┐
│                                                                            │
│   Next.js 16.3.2 app                                                       │
│   ├── public, cacheable    server components + ISR   (SEO surfaces)        │
│   ├── per-user overlays    client islands             (saved, met-here)    │
│   ├── ~40 route handlers   guard-first                                     │
│   └── MCP endpoint         /api/mcp                                        │
│                                                                            │
└────────────────────────────────────────────────────────────────────────────┘
             │                                            ▲
             ▼                                            │
   ┌──────────────────┐                    ┌──────────────────────────────┐
   │  MongoDB Atlas   │◀───────────────────│  GitHub Actions (cron 08:00) │
   │  India region    │                    │  · npm run scrape  5-10 min  │
   └──────────────────┘                    │  · npm run send-digest       │
             ▲                             │  · Playwright render (§2b)   │
             │                             └──────────────────────────────┘
   ┌──────────────────┐
   │ Browser          │  IndexedDB outbox (captures survive offline)
   │ service worker   │  private APIs network-only; static cached
   └──────────────────┘
```

**Why the scraper is not serverless.** A full run is 5–10 minutes and ~700 upstream requests, and the
company-microsite path needs a headless browser. That is past every serverless limit. Running it on a
GitHub runner is what makes hosting the app on serverless viable at all — and it means there is no
shared secret and no API route to protect.

**Why `bom1`.** Every user, the whole corpus and the Atlas cluster are India-region, and all formatting
is pinned to Asia/Kolkata. A US default region adds a round trip to every query for nothing.

---

## 3. Bounded contexts

Four domains. The dependency direction between the first two is the single most important rule in the
system.

```
 ┌───────────────────────────────────────────────────────────────────────────┐
 │  INGESTION            write-only · batch · no user in scope               │
 │  Source · adapters · pipeline · normalizer · dedupHash/clusterKey ·       │
 │  LLM tagging · city gate · pruneStale · connectionScore                   │
 │  owns: lib/scrapers/**, lib/llm/**, lib/companies/**                      │
 └───────────────────────────────┬───────────────────────────────────────────┘
                                 │ produces Event rows
                                 ▼
 ┌───────────────────────────────────────────────────────────────────────────┐
 │  DISCOVERY            public · anonymous-first · cacheable                │
 │  Event reads · buildEventFilter · facets · calendar · search ·            │
 │  relevanceScore · SEO surfaces (event/topic/venue/organizer pages,        │
 │  sitemap, JSON-LD)                                                        │
 │  owns: lib/events/**, app/(public)/**                                     │
 └───────────────────────────────┬───────────────────────────────────────────┘
                                 │  ▲
             Interaction.eventId  │  │   NEVER the reverse
                                 ▼  │
 ┌───────────────────────────────────────────────────────────────────────────┐
 │  RELATIONSHIPS        per-user · private · offline-capable                │
 │  Person · Interaction · Contact · Folder · contactKey · capture/outbox ·  │
 │  merge · follow-ups · export                                              │
 │  owns: lib/people/**, lib/contacts/**, lib/scan/**                        │
 └───────────────────────────────────────────────────────────────────────────┘

 ┌───────────────────────────────────────────────────────────────────────────┐
 │  OPERATIONS           admin · low traffic · high blast radius             │
 │  submissions review · source management · feed quality · audit log ·      │
 │  soft delete · metrics                                                    │
 └───────────────────────────────────────────────────────────────────────────┘
```

### The rule: DISCOVERY MUST NOT DEPEND ON RELATIONSHIPS

Relationships references Discovery (an `Interaction` carries an `eventId`). Discovery never imports
from Relationships. One direction, no exceptions.

Three things follow, and they are why this rule is worth stating as architecture rather than style:

1. **The public surface renders with zero user data**, so it can be cached, indexed and shared. The
   moment an event page needs a `Person` lookup to render, it is no longer cacheable.
2. **A failure in the people layer cannot take down discovery.** Different availability requirements:
   discovery is the front door, relationships is a logged-in tool.
3. **"You met 4 people here" is a client-side overlay, not part of the server-rendered page.** Same
   pattern the feed already uses for saved state. This is the one place the architecture visibly
   constrains the product, and it is the correct trade — SEO and shareability are worth more than a
   server-rendered personal detail.

### The join

```
   Event ◀──── eventId ────  Interaction  ────▶ Person
                                  ▲
                             contactId
                                  │
                               Contact  ────▶ Folder ────▶ Event (denormalised)
```

`Interaction.eventId` is the spine. It replaces today's `Contact → Folder → Event` chain, whose second
hop is null in practice — which is why the tracker reports "People met: 0" over a folder holding forty
scans.

---

## 4. Layers, and what may import what

```
  ┌─ Layer 4  client islands        'use client' · interactivity, per-user overlays
  │            ▲ props only
  ├─ Layer 3  server components     data fetch · generateMetadata · JSON-LD
  │            ▲
  ├─ Layer 2  route handlers        guard FIRST, then validate, then act
  │            ▲                    a route NEVER imports another route
  ├─ Layer 1  services              mongoose · resolvePerson · upsertContact · ingest
  │            ▲
  └─ Layer 0  pure functions        NO mongoose, NO I/O — unit-tested
              buildEventFilter · buildPersonFilter · connectionScore ·
              relevanceScore · contactKey · seo · csv · validators
```

**Layer 0 is where correctness lives.** Every rule that must not drift is a pure function shared by its
consumers, so a filter cannot behave differently between a list, its count and its facets. The
existing three builders (`lib/events/query.ts`, `lib/contacts/query.ts`, and `lib/people/query.ts` to
come) are the same pattern three times, deliberately.

**Two invariants that have already cost real time here:**

- **Guard before validate, in every route.** Reversed, an anonymous caller sending a bad body gets
  `400` instead of `401` — which tells a stranger their payload parsed far enough to be judged.
- **A route module must never import another route module.** Doing it once put *every* `/api/*` path
  into a 404, including `/api/auth/csrf`, because a route file is a framework entry point and importing
  one puts it in a second module graph. Shared code goes to Layer 0 or 1.

---

## 5. Key flows

**Ingestion (nightly, no user).**
```
Actions cron → discover handles → scrape per source (isolated try/catch)
  → normalize → city gate → LLM tag (batch 5, cascade ICA→NVIDIA→Anthropic→keywords)
  → derive clusterKey + dedupHash + connectionScore + companies
  → upsert-and-merge (gap-fill only) → pruneStale
```
Every source is isolated: one dead feed contributes zero events and can never fail a run.

Organizer announcements found in a digest enter through `lib/scrapers/data/reviewed-events.json`.
Verify the specific edition, Bengaluru location and dates on a public organizer page. Check the
directory for the same occurrence before adding it. Keep one stable ID per edition across schedule
corrections. The file holds public facts and the organizer's event URL. Mail, attendance records,
and unresolved leads stay in the research dataset. On a change to this file on `main`, the scraper
imports just the reviewed events with pruning disabled. Its scheduled run also includes them.

**Discovery (anonymous).**
```
GET /events/[id]  → server component → visibilityClause + canViewEvent
                  → generateMetadata + JSON-LD (public only)  → ISR cache
                  → client island hydrates: saved state, "you met here"
```

**Capture (offline-first).**
```
scan/type → IndexedDB FIRST → POST /api/contacts (idempotent on clientId, 200 on replay)
  → pickWritable allowlist → Contact.save() → pre('validate') derives contactKey
  → resolvePerson → recordInteraction('met', eventId)
```
The client never resolves identity — it is offline and cannot see the corpus. The server assigns it.

**Recall.**
```
GET /people → buildPersonFilter → Person list (one card per human, history inside)
GET /people/[id] → Person + Interaction timeline + merge suggestions
```

**Operations.**
```
admin action → requireAdmin → impact preview (what this affects, who tracked it)
  → soft delete / mutate → AuditLog row → undo available
```

---

## 6. Cross-cutting concerns

| Concern | Where it lives | The rule |
| --- | --- | --- |
| **Identity** | `auth.ts`, `lib/api-auth.ts` | Two tiers only: `requireUser` for per-user data, `requireAdmin` for anything global. Admin fails **closed** — unset allowlist means 503, never "any signed-in user" |
| **Visibility** | `lib/events/query.ts`, `lib/events/visibility.ts` | `visibilityClause` for list/aggregate reads, `canViewEvent` for id-addressable reads. Every filter carries the `{$exists:false}` arm — ~1500 documents predate the field, and omitting it does not narrow the feed, it **empties** it |
| **Offline** | `lib/scan/outbox.ts` | IndexedDB first, then post. App-level, not the service worker — `sw.js` returns early for non-GET and deletes non-current caches on activate, so a queue there would be lost on a version bump |
| **Caching** | ISR on public pages; network-only for private APIs in `sw.js` | Public is cacheable *because* Discovery has no user dependency. Private data is never cached — that was a real cross-account leak in v2 |
| **Notifications** | `lib/notifications/**` | Event-triggered beats scheduled. Weekly rhythm by default, daily opt-in. Email first: iOS web push needs a PWA install nobody does |
| **Rate limiting** | `lib/security/rate-limit.ts` | Per-instance memory on serverless, so it is a nuisance filter, not a control. Anything that must actually be bounded needs shared state |
| **Outbound fetch** | `lib/security/safe-fetch.ts` | Every user-supplied URL. Decide on the **expanded address**, never on its spelling |
| **Observability** | diag scripts + admin metrics | Measurements, not impressions. A metric that cannot fall is not a metric |

---

## 7. What we deliberately do not build

Ticketing, payments, capacity and waitlists, attendee check-in — all of them presume owning the event.
No relationship-strength score (a fabricated warmth number is worse than none). No unified search
collection (federate the two builders instead; Mongo permits one text index per collection and events
carry a privacy predicate that must not be routed around). No "who's going" from our own users until
there are enough of them to fill it. No native app yet — the API is REST, so a native client stays
additive whenever it happens.

---

## 8. The architectural bet, stated plainly

Discovery is a **commodity with distribution economics** — someone with a team, a Play Store listing
and weekly SEO output will out-list a solo developer, and one already is. Relationships is a **data
asset with switching costs** — the record of who you met is worth more the longer you use it, and
nobody in this market keeps it.

So the architecture deliberately makes discovery *cheap, cacheable and indexable* — a front door built
for search engines and shared links — and makes relationships *private, offline-capable and
durable*. The one-directional dependency between them is what lets each be optimised for a different
thing without either compromising the other.

The risk in this bet is concentration: if the ingestion pipeline degrades, the front door closes and
the people layer never gets used, because nobody arrives. That is why supply work stays ahead of
everything else in sequencing despite not being the differentiator.

---

## 9. Card exchange and event presentations — 2026-10-27

Implemented within Relationships on `codex/hobnob-people`, following
`docs/superpowers/plans/2026-10-27-hobnob-people.md`. Photo URLs were explicitly selected for the
first release; uploads and another storage provider are not introduced.

```text
User.card (base + revocable token + persistent public profileId + private activeFolderId)
   ├─ base projection → /c/<token>
   └─ owned Folder.cardPresentation (published bio/photo/label + opaque publicToken)
          └─ explicit context → /c/<token>?event=<publicToken>
                 └─ recipient reviews → Contact.cardSnapshot + sourceProfileId
                        └─ existing recipient-owned Person/Interaction
```

Measured against signed-in Hobnob on 2026-10-27: the base card and QR stay independent of the active
event, and an explicit inactive event link retains its event bio. PulseBLR follows that contract.
The QR screen selects a base or explicitly published event URL for QR/copy/download/native Share.
Changing the active selection never rewrites another event link. Invalid, archived, unpublished,
implicit or foreign context tokens return 404 rather than falling back to a different introduction.
Event labels are explicit published text, never inferred from private folder names. Account photos,
account email, owner IDs and folder IDs are not public card fields. Phone remains separately opt-in.
Instagram and bounded safe named links use the same allowlist in public HTML, vCard and snapshots.
The vCard NOTE contains the selected published bio, including escaped line breaks, never private notes.

`Contact.cardSnapshot` preserves the published photo/bio/label at capture time and cannot be rewritten
through the contact edit endpoint. A person's portrait is recomputed from their newest encounter
that supplied one. A publisher changing or disabling a card does not erase information recipients
already deliberately saved. Photo references remain external URLs; photo hosts receive image requests
with no referrer, and removing a card cannot revoke those URLs or downloaded copies.

The scanner recognises only the configured canonical origin or the app's actual browser origin,
then fetches a fixed local card endpoint with the selected event token. URL tokens remain revocable
read capabilities, never identity keys. Rahul approved stable card identity on 2026-10-28: a random
`cp_` plus 22 base64url characters identifies a published profile across events and URL rotation.
It exposes no account identifier and grants no read access by itself. `User.card.profileId` is
initialized atomically, not through a random hydration default. Nested atomic card edits cannot
resurrect a concurrently rotated token. Valid enabled legacy public reads may initialize only this
metadata; rejected context/token reads cannot write identity metadata.

`Contact.sourceProfileId` is immutable after capture. Recognised source cards use `card:<profileId>`
before LinkedIn/email/phone/name, and Person keys also retain strong channel aliases, never a weak
name alias for a source card. A recipient-scoped scalar unique partial Person source claim includes
merged tombstones; lookups follow their existing merge chain. A first card can reuse one compatible
strong-channel owner. Contradictions stay separate with the existing merge/dismiss review flow.
Source-aware merge provenance records original loser captures and actually added aliases so unmerge
can restore later source captures without stealing the winner's pre-existing shared-channel rows.
Post-tombstone catch-up and bounded canonical settlement after capture/met writes repair a capture
arriving during the merge. Source replays use the original stored folder and repair stale attachments
without another encounter. Weak-name upserts require an absent source claim, rather than an equality
to null that MongoDB would synthesize into an invalid newly inserted legacy Person.
Canonical person IDs group event counts; legacy alias bridging declines ambiguous matches.

No-event capture is explicit (`withoutEvent:true`), backed by one owned implicit `Not at an event`
folder. It cannot publish an event presentation, and contributes no event to repeat counts. Exactly
one folder, queued folder, or explicit no-event context is accepted. Already resolved, reviewed
captures sync offline even if the publisher later rotates or disables the card; sync does not fetch
the publisher again. Each save attempt retains its clientId across retries.

New outbox saves require a known account before HTTP or IndexedDB writes and snapshot that account
before awaiting anything. Loading clears stale account ownership, and drains stop when it changes.
A deferred failure cannot stamp A's reviewed capture as B's. Unknown-owner saves keep the form for
retry. Existing unstamped legacy migration retains its previous policy under a known account; no new
capture or folder may enter that legacy state.

`lib/people/recall.ts` resolves owned encounter/note candidates before the pure person filter is
applied. List, totals, facets and export use that same resolution contract. Event and folder filters
intersect; person-field text OR note matches are then intersected with those constraints. No matches
is an explicit empty set. It never means dropping a constraint. The public event title join respects
the existing visibility predicate; deleted event references use the recipient's stored folder name.

Service-worker v5 introduced network-only handling for People/card APIs and private presentation
pages. Activation removes previous dynamic caches and preserves IndexedDB.

### Mutual card exchange (29 November 2026)

An issuer with a published card creates a single-use invitation, optionally for a public event.
The recipient reviews the invitation and explicitly shares their own published card. Scanning an
ordinary LinkedIn or vCard QR still saves a private encounter. Its share-back action starts a
separate invitation.

Printed-card photos are read on the device. Where a native text reader is unavailable, the scanner
loads its English recognition worker and model from PulseBLR on the first photo. The scan review
shows the recognized fields for correction before the user saves the contact.

`CardExchange` stores the invitation token hash, account references, an optional event, and a
24-hour expiry. Opening the URL only reads the invitation. Acceptance claims it and saves both
encounters through the existing owner-scoped Contact and Person services in one MongoDB
transaction. Each participant gets the other person's published fields and their own People entry.
Notes and reminders remain with each participant. Account deletion removes associated invitations.

On 15 December 2026 the guest path was extended to both reusable cards and invitations.
Guests can download only the visible contact fields, then generate a reply vCard QR locally.
Generating a QR leaves the invitation open and keeps typed details on the guest’s device.
The other person scans the reply and can save it to People after review. For automatic
two-way saving, sign-in returns to the same invitation. New members can publish a card
there before explicitly accepting. The open invitation refreshes the issuer’s People list
when acceptance is confirmed.

## 10. Events and People presentation

### Current presentation — main-style Events, 2026-10-31

Rahul's latest request restores main's Events presentation while retaining Add people and My card
in this feature branch's shared header. Main at `a7182e1` supplies the hero, live-count/week-ahead
hierarchy, visible event shelves, desktop filter rail and normal event listing/pagination. The
compact heading/disclosure and extra per-row action frame from the preceding cleanup are historical.

The inline People panel remains removed; private People continues on its existing route and APIs.
Header typed capture, My card, focused event/Tracker capture and return-path handling retain the
feature branch's existing ownership, confirmation and privacy contracts. Restoring main's visual
composition must preserve account-change/request fences and the unconditional tech-only feed.
Displayed numbers derive from current filtered data rather than the screenshot. No backend, model,
dependency or production environment changes are introduced; main integration still requires later
approval. Fresh runtime evidence is required for this presentation.

### Earlier compact presentation — 2026-10-31

This records the preceding cleanup. Its Events composition is superseded above; its independent
People/capture boundaries and removal of the inline home People area remain applicable.

Rahul's annotated screenshot request removes the inline People panel from Explore and adds Add
people to the shared header immediately before My card. It explicitly supersedes the 29 October
always-mounted combined home layout below. The existing event feed uses the full available content
column; the existing private `/people` route remains reachable through shared navigation and event
links using its ordinary `eventId` filter. New links must not target a removed home People anchor.

Header Add people starts the existing typed scanner with an appropriate return path and the explicit
owned folder/event or no-event choice. Event-row capture keeps the event context and the existing
confirmed folder-preparation path. The standalone People page continues to reuse the existing People
owner and scoped APIs. Explore does not need Person list/facet/next-action requests for a sidebar.
Public event HTML, metadata and API responses still do not join private relationship data.

This is a change in presentation and navigation over the existing model, API and capture boundaries.
It adds no backend, dependency or model, deletes no data, and changes no production environment.
Feature-branch work continues; main merge remains subject to Rahul's later approval. New runtime
verification is required; the earlier combined-layout evidence below is retained with its date.

### Earlier combined Explore workspace — 2026-10-29

The following describes the earlier home composition. Its layout, mounted-section and home-query
requirements are historical where superseded above. Its capture, privacy and relationship rules remain.

Approved for feature-branch implementation and real-data review, with merge to main held for Rahul.
The existing event feed composes a separate authenticated People client island. Public event
payloads, HTML and metadata do not join Person data. Home revalidates event data on account change;
People/next-action results are fenced by account and query, and event-context resolution is fenced
against a newer selection. A People failure leaves discovery usable.

Event-feed query keys retain their existing meanings; embedded People keys use `people.`. Root
owns `people.eventId`; the embedded panel preserves it while writing its own search/presets. Clearing
context cannot be undone by a stale URL writer. Existing standalone `/people` uses its original
query contract. Both sections stay mounted, with in-page mobile anchors and explicit pagination.

`GET /api/folders/for-event` resolves only an owned destination and writes nothing. Its POST requires
an authenticated user, a valid event ID and explicit confirmation before DB work; visible Event
authorization carries all visibility fields. The existing folder service is reused in strict mode
without adopting an unrelated manual folder. Same-name different-event collisions get bounded,
human-readable suffixes; tracker adoption remains available for an unlinked same-name folder via
its existing explicit status transition. Archived destinations are not silently restored.

Tracker's private read now includes a batched canonical relationship summary over its visible tracked
event set and uses the existing combined follow-up service. Tombstone and migrated-client overlap
rules are reused, not redefined. New source-aware captures therefore appear in Tracker as well as
People. No new model, dependency or shared public/private response is introduced.

Completing a Contact reminder through the existing phase6 endpoint settles its canonical Person
after the Contact save. This recomputes `nextActionAt` for People as well as removing the Tracker
reminder; replaying completion does not create an encounter.

Preview data is separate from the source database. The guarded importer copies only explicitly
allowed public scraped engineering Event fields, preserves IDs for real links and uses insert-only
upserts. Source accounts/People/private notes are never read. The retained local-review captures
are labelled Preview; verification actors use exact scoped cleanup. No scraper, mail or LLM run is
part of this data preparation.
