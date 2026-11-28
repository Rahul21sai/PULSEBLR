# Hobnob-inspired People Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Make People the place to exchange a card at an event, remember the person afterwards, and act on the next follow-up.

**Architecture:** Extend PulseBLR's existing Relationships context. `User.card` owns the published card; `Contact` records an encounter; `Person` represents a human; `Interaction` records history. Keep the current MongoDB, NextAuth, QR engine and IndexedDB outbox.

**Tech Stack:** Next.js 16.3.4, React 19.2.4, TypeScript, MongoDB/Mongoose, NextAuth v5, existing `qrcode` and `zxing-wasm`.

**Spec:** `docs/plan-and-architecture.md`, `docs/superpowers/specs/2026-09-09-system-architecture.md`, and `docs/superpowers/specs/2026-09-09-hybrid-events-people-architecture-design.md`. Current implementation supersedes historical gap lists in those documents. The proposed feature decisions and observed reference behaviour are recorded below.

**Status:** Implementation authorised on 27 October 2026 and developed on `codex/hobnob-people` in an isolated worktree. Rahul selected photo URLs first and uploads later, and approved stable card-profile identity on 28 October. Base QR/profile remain independent of the active event; explicit event URLs retain the selected published context. Encounter snapshots preserve earlier introductions. No application dependency or external storage service is added. See the architecture owner's section 9 and `docs/verification/hobnob-parity/comparison.md` for the current delivered contract and verification; the original public-only observations below are historical.

**Review:** An independent builder review found no remaining material blocker for Milestone A. Its folder-API correction is incorporated: the current endpoint already returns the complete list.

## Global constraints

- Preserve `Person = human`, `Contact = encounter`, `Interaction = history`; do not create another directory or identity system.
- Every private query and write is scoped by `userId`. Guard first, validate second, then connect to MongoDB. Id-addressable denials use 404.
- Keep capture offline-first and idempotent on `clientId`. Public-card resolution itself needs a network; a decoded URL alone is not a resolved contact.
- The card token remains a revocable sharing capability, not a person's identity key. Do not expose Google `sub`, accept client-chosen `personId`, or add `pb:<token>` to contact keys.
- Never write into the other participant's contacts merely because their card was viewed or saved.
- Published card fields go through one allowlist. Phone remains opt-in. Never derive a public event label from a private folder or tracker entry without a separate publish action.
- Keep public feed behaviour, ingestion and hosting architecture unchanged. New infrastructure, dependencies and architecture changes require approval under `AGENTS.md`.
- Use the current tokens and shared primitives in `app/globals.css`, `docs/design-direction.md` and `docs/design-decisions.md`. Hobnob's lime palette, pill controls and branding are reference observations, not PulseBLR design decisions.
- Read the relevant installed Next.js guides before implementation. Run a production build for route changes; restart the dev server after adding fields to existing Mongoose models.

## Review focus

1. A scan of an old, disabled or lookalike card URL must not expose stale details or silently save a generic website as a person. Tasks 1 and 3 cover this.
2. Two accounts sharing a PWA installation must not read one another's People or card data through Cache Storage. Task 1 covers this under a production worker.
3. A folder load failure, seventh folder, empty account or interrupted network must leave a usable recovery path. Tasks 2 and 3 cover this.
4. Filtering by event or notes must constrain the query before pagination, count, facets and export. Task 4 covers a match beyond the first page.
5. Changing event presentation must preserve the independent base QR, explicit event links and earlier encounter context. Stable profile identity distinguishes equally named cards; source-less name-only captures keep their weak fallback.

## 1. What was reverse engineered

Target: [gethobnob.vercel.app](https://gethobnob.vercel.app/). Inspection date: 27 October 2026.

Used the local `reverse-engineer-anything` skill identified by `Downloads/REA/review/verification.md`. Its reviewed instructions are pinned to upstream commit `59dc48db20fa8cdf9c5468afbe658d86323b3134`. The executable was outside that review; the investigation used the skill's pinned npm runtime, `rea-agents@6.8.0`, with bundled Node 24.22.1. No REA MCP setup or native analysis engine is needed for this browser investigation.

REA performed a bounded, fresh-profile browser scenario through `/`, `/login`, `/signup`, `/privacy` and `/terms`. No account was created, credentials entered, profile saved, photo uploaded or connection added.

**Retained evidence:** `C:/Users/LOCAL_USER/Downloads/REA/hobnob-2026-10-27/`.

- `public-scenario.json`: exact declared actions and capture settings.
- `public-capture.json`: REA Evidence `ev_9d74ed51476e9951229e401a0ca25ae8ae55239a10b65e51f72d159dd6b821a1`.
- `landing.png`, `login.png`, `signup.png`, `privacy.png`, `terms.png`, plus DOM/accessibility artifacts.
- `script-export.json`: REA Evidence `ev_683422b80fba7e40b14b09478a55d7ff6818298f0ff5bedd51342cfde8ca088d`, linking exported scripts and hashes back to that capture.
- `javascript-evidence.json` and `javascript-summary.json`: static analysis of the two selected login/signup chunks, parent Evidence `ev_276cc782addb3865d28f4428ee5886d5eba6465017d4a4e2b797e9d7195828dc`. The other 32 exported files are outside the selected analysis; graph relationships remain partial.

All declared page steps completed. The owned browser terminated after capture. Page snapshots report complete coverage for their selected sections. The overall capture reports **incomplete network-content coverage**: some selected response bodies were unavailable, despite 394 retained events and zero dropped events. This is not a complete recording of Hobnob's backend or authenticated application.

| Finding | Evidence class | What it establishes |
| --- | --- | --- |
| “One code. Everything about you.” and three feature explanations | Observed landing DOM and screenshot | Hobnob presents a single card/QR, event-specific photo/bio, and people filed by event. |
| Email/password and Google login; signup includes username | Observed login/signup UI | Public authentication options and the advertised `/u/your-username` card URL shape. No successful authentication was exercised. |
| Login/signup server-action references, pending/error states and initial username suggestion | Captured client code plus bounded REA static analysis | Client forms reference `loginAction` and `signupAction`; manual username edits stop the name-based suggestion. Their server implementations and enforcement are not recovered. |
| Public cards can include photo, bio, links and optional phone; event links expose an event name | Hobnob's published privacy statement | Intended publication semantics. It does not prove the authenticated editor implements every claim correctly. |
| Photos use public storage URLs; listed providers include Vercel, Neon and Cloudflare R2 | Hobnob's published privacy statement | Operator-declared infrastructure and retention caveat, not independently verified database/storage architecture. |
| Dashboard editor, upload, save-back, event switching and directory internals | Unobserved behind authentication | Do not claim a complete clone, exact API contract or working mutual-save behaviour. These details remain open for a later authorised signed-in walkthrough. |

## 2. What PulseBLR already has

Checked source on local `main` at `a7182e1`; the checkout was already ahead of `origin/main` by two commits, with unrelated `tsconfig.json` and `.superpowers/` changes. Preserve those changes.

| Reference idea | Current PulseBLR owner | Plan |
| --- | --- | --- |
| Stable, editable QR card | `app/card/page.tsx`, `app/settings/MyCardSection.tsx`, `app/api/me/card/route.ts`, `lib/models/User.ts` | Reuse. Ordinary edits already preserve the token; rotation is explicit. |
| Public card and save to phone contacts | `app/c/[token]/page.tsx`, `app/api/card/[token]/route.ts`, `lib/contacts/vcf.ts` | Reuse; consolidate duplicated public projections. |
| Save someone, then show your code back | `app/c/[token]/SaveToFolder.tsx`, `lib/scan/outbox.ts` | Repair folder selection and add the missing scanner resolution path. |
| Directory and encounter history | `app/people/page.tsx`, `app/people/[id]/PersonDetailClient.tsx`, `lib/people/service.ts` | Preserve one row per human and the existing detail/timeline. |
| Search, tags, merge, export, follow-up drafts | `lib/people/query.ts`, `app/api/people/**`, `app/people/MergeSheet.tsx` | Reuse; add event/notes recall instead of rebuilding these. |
| Event-specific face and bio | Not present in `User.card` or encounter DTOs | Add in a later milestone with publication and photo-storage decisions. |

Two verified implementation gaps shape the first milestone:

- `parseScanPayload()` treats PulseBLR's own `/c/<token>` URL as an ordinary URL. The in-app scanner therefore does not load the public profile that the stock phone camera can open.
- `public/sw.js` omits `/api/people` and `/api/card` from its network-only prefix list, and caches successful navigations/API responses without checking `Cache-Control`. Public-card HTML is also eligible for navigation caching. A route's `no-store` header alone does not close that worker cache path. This is source evidence; no live cross-account exploit was attempted.

## 3. Proposed People experience

Keep the existing People list as the primary screen. Add a compact action row: **My card**, **Scan**, **Add person**. Preserve **Folders** as an available secondary destination while event recall is added; do not remove working navigation in this feature.

- **My card:** opens the existing full-screen QR view. Editing reuses the existing card editor; changing a link or headline keeps the same QR.
- **Scan:** choose the recipient's event/folder, scan a PulseBLR or supported third-party code, review details, add a private note/follow-up, save, then show your own code.
- **Add person:** opens the existing typed capture mode with the same folder choice and save contract. It does not POST a bare Person.
- **By event:** selecting an event/folder narrows the existing people list, counts and export. Someone met more than once still has one row, with encounters inside.
- **Recall:** existing identity/company search remains; later extend matching to both capture notes and timeline notes. Existing follow-up drafting remains an explicit action.

```mermaid
flowchart LR
  A[People] --> B[My card]
  A --> C[Scan or add]
  B --> D[Public card]
  D --> E[Review and choose my event]
  C --> E
  E --> F[Contact and outbox]
  F --> G[Existing Person and Interaction]
  G --> H[Recall by event and notes]
  H --> I[Existing follow-up actions]
```

The action labels above describe the proposed flow, not copied Hobnob copy. Preserve PulseBLR's current editorial rows, restrained accent, keyboard focus, real 44px targets and bottom-nav clearance. Avoid adding a large new hero above the directory.

## 4. Delivery milestones

| Milestone | Deliverable | Planning estimate, not a commitment |
| --- | --- | --- |
| A — dependable exchange | Tasks 1–3: card entry point, own-card scan/review/save, folder recovery, cache and publication safeguards | 2–3 focused development days |
| B — event-aware recall | Task 4: shared event/folder filtering and note matching across list/count/facets/export | 1–2 days |
| C — event-specific face and bio | Task 5: owner-chosen presentation plus encounter snapshots, after storage/publication approval | 2–4 days after those decisions |

**Recommended first release: A.** It is useful on its own and uses current dependencies. B and C follow without replacing the directory.

## 5. Implementation tasks

### Task 1: Unify the published card contract and close the cache gap

**Files:** create `lib/cards/public-card.ts`, `lib/cards/input.ts`, `tests/public-card.test.ts`, `tests/card-input.test.ts`; modify `app/api/me/card/route.ts`, `app/api/card/[token]/route.ts`, `app/c/[token]/page.tsx`, `public/sw.js`, and `scripts/diag-api-auth.ts`.

**Interfaces:** `projectPublicCard(card, fallbackName): PublicCardDTO` is the single publication allowlist. `validateCardPatch(input: unknown)` returns a discriminated success/value or failure/field/error result and performs no I/O. Preserve existing `MyCardDTO`/`PublicCardDTO` compatibility.

- [x] Pin projection cases: disabled cards are rejected by their loader; the unpublished phone value is absent from public JSON/HTML/VCF (a null JSON field is allowed); account email/image are never automatic card fields.
- [x] Validate malformed JSON, non-object bodies, booleans, exact schema string limits, canonical LinkedIn input and http(s) website URLs. Reject unsafe schemes without returning a schema/model error. Keep `requireUser()` before parsing, and validation before `connectDB()`.
- [x] Reuse the projection in both public loaders; do not import one route module from another. Keep token generation, rotation and `ensureUser()` semantics.
- [x] Make `/api/people`, `/api/card`, `/c/` and any HTML page that renders private card/profile data network-only in the worker. Explicitly check `/card`, `/settings` and `/people/[id]`; audit whether their anonymous HTML carries data rather than assuming every page is only a shell. Honour response `no-store` in cache writes as a second safeguard.
- [x] Bump current cache names so activation removes old dynamic responses. Preserve IndexedDB captures and static asset caching.
- [x] Verify disabled/rotated links, vCard redaction, auth-before-validation, and upgrade from a seeded old worker cache. Under a production worker, visit a card, disable it, go offline: it must not reappear. Verify account A's People data is unavailable to account B offline.

**Pass:** pure validation/projection tests pass; auth diagnostic refuses anonymous writes; no People/card response is added to Cache Storage; old dynamic entries are purged. No database migration is needed for Milestone A.

### Task 2: Put the existing exchange tools inside People

**Files:** modify `app/people/page.tsx`, `app/card/page.tsx`, `app/settings/MyCardSection.tsx`, `app/scan/page.tsx`, `app/c/[token]/SaveToFolder.tsx`; extract only the folder picker or card editor needed into `app/components/scan/` or `app/components/cards/` after checking existing components.

**Interfaces:** route to existing `/card` and typed `/scan` flow. A shared folder picker returns an owned `FolderDTO`; it distinguishes loading, error and a successful empty list. Save still produces a `ContactInput` and calls `saveContact()`.

- [x] Add My card and Add person entry points beside Scan. Preserve People URL filters and existing Folders access when returning from a capture.
- [x] Reuse one editor rather than copy settings field definitions. Make the QR close action return to the originating People/folder flow with a validated local return path.
- [x] Replace the public save page's six-folder truncation with a reachable full picker. Existing `GET /api/folders` returns the complete `{ folders }` list; consume it without adding an API pagination contract. Show explicit retry on load failure.
- [x] For zero folders, reuse the existing create-folder action inline and continue the pending card save after success. Do not invent an implicit no-event folder in this milestone; that is a separate architecture decision already described in the older spec.
- [x] Distinguish “saved”, “queued on this device”, and “could not save”. Prevent rapid repeated taps from minting duplicate captures in the same save attempt; retries reuse its `clientId`.
- [x] Verify at 390px and desktop: zero folders, seven or more folders, long labels, failed folder fetch, queued save and signed-out visitor. Preserve anonymous Save to contacts.

**Pass:** a new user can create a folder and keep the scanned person's context; every folder remains reachable; a failed fetch never claims no folders exist; saving never touches the card owner's data.

### Task 3: Resolve PulseBLR card QRs through the existing capture path

**Files:** create `lib/scan/pulseblr-card.ts`, `lib/cards/to-contact.ts`, `tests/pulseblr-card.test.ts`; modify `app/scan/page.tsx`, `app/c/[token]/SaveToFolder.tsx`; extend the existing contact-flow diagnostic only where its scenarios can be reused.

**Interfaces:** `parsePulseblrCardUrl(raw: string, trustedOrigin: string): { token: string } | null` is pure. `publicCardToContactFields(card: PublicCardDTO)` returns the existing editable contact fields. Resolve through the fixed same-origin `/api/card/<encoded-token>` route; keep networking outside `parseScanPayload()`.

- [x] Test exact origin/path/token recognition, encoded separators, embedded credentials, spoofed subdomains, unexpected ports, non-http(s) URLs and unrelated `/c/` links. Use the app's configured canonical origin as a trusted input rather than a caller-supplied fetch destination. Explicitly account for local/preview deployment origins without accepting arbitrary origins.
- [x] On a recognised card, fetch only the fixed local API path. Do not fetch arbitrary QR URLs or scrape Hobnob/LinkedIn profiles. If a later feature fetches caller URLs, it must use `safe-fetch.ts`.
- [x] Map only published fields into existing `ContactFields` for review. Preserve the original decoded URL in `rawPayload`; do not overwrite the person's website with that transport URL. Do not copy the publisher's event ID into the recipient's folder.
- [x] Reuse the same mapping on SaveToFolder. Save through the outbox and existing contact service; retain the scanner's repeated-payload cooldown.
- [x] Add loading/retry/disabled-card states. Offline resolution must not pretend that a cached or unresolved URL is a verified profile; manual entry remains available. Once details have been resolved and reviewed, offline save may queue the capture.
- [x] Verify the same published LinkedIn captured from a LinkedIn QR and a PulseBLR QR resolves to one Person; repeated `clientId` produces one Contact/met interaction. Token rotation must not become a new identity tier.

**Identity limit:** current `resolvePerson()` can reuse weak `nm:<name>` keys for newly captured contacts. This milestone does not claim that two different people with only the same name are automatically distinguished. Show review before saving; leave conservative weak-key resolution/source-profile mapping to an explicit follow-up design rather than silently changing identity rules.

**Pass:** stock-camera and in-app scans present the same public details; existing non-PulseBLR QR formats keep working; hidden/private fields cannot enter the capture from the public DTO.

### Task 4: Add event and note recall without splitting query semantics

**Files:** modify `lib/people/query.ts`, `lib/people/service.ts`, `app/api/people/route.ts`, `app/api/people/facets/route.ts`, `app/api/people/export/route.ts`, `app/people/page.tsx`; create a focused `lib/people/recall.ts` if orchestration would otherwise bloat the service; extend `tests/people-query.test.ts`, `tests/people-api-shape.test.ts` and the existing write-path diagnostic.

**Interfaces:** extend `PersonQueryParams` with optional `eventId` and `folderId`. Add `resolvePersonRecallFilter(userId: string, params: PersonQueryParams): Promise<Record<string, unknown>>` in the service layer, consumed by list/facets/export. It composes the existing pure `buildPersonFilter()` with scoped candidate Person IDs from `Interaction` and `Contact`. Event and folder constraints intersect; text matches person fields OR note candidates. Zero event/folder candidates means no matches, never no filter. Zero note candidates must still permit matching identity fields.

- [x] Add an owned-folder selector alongside existing company/tag facets. For linked events, dedupe by event ID; retain a folder filter for manually named events with no corpus ID. Preserve empty owned folders at count zero.
- [x] Match `q` against existing person fields OR the same user's `Contact.note` and `Interaction.note`, using escaped input and current length limits. Do not confuse private notes with published bio.
- [x] Feed event/folder/notes constraints into one shared query-resolution contract consumed by list, total, facets and export. Apply constraints before sorting and pagination; never post-filter the first 40 rows.
- [x] Preserve each facet's own-dimension-drop behaviour. Check combined q/company/tag/event filters, an event removed from the corpus, merged people and a note match beyond page one.
- [x] Use fixture diagnostics for MongoDB behaviour; use pure tests for query composition and invalid IDs. Require cross-user event/folder/note isolation and identical membership between filtered list and export.

**Pass:** “the person from that event” and a phrase recorded in a note can find the right existing human; counts and export agree; no event/person copy is created.

### Task 5: Introduce event-specific photo and bio

The design checkpoint was resolved during implementation: Rahul chose photo URLs first. Direct
reference verification corrected the initial active-event assumption: the base QR always shows the
base profile, and explicit published event links retain their context. File uploads remain deferred.

**Files affected:** `lib/models/User.ts`, `lib/models/Folder.ts`, `lib/models/Contact.ts`, `lib/models/Person.ts`, `lib/contacts/types.ts`, `lib/person-types.ts`, `lib/people/service.ts`, shared card projection/editor, `/card`, `/c/[token]`, and person row/detail rendering. No image-upload route or storage dependency was added.

- [x] Confirm the publication model before schema edits: independent base card, explicit event links, preview/publish and private-by-default event drafts. Keep the same base QR; editing bio/photo must not rotate its capability token.
- [x] Attach event presentation to an **owned Folder**. The private active-folder pointer selects the owner's current event; it never changes base projection or another event URL. Invalid/unpublished/archived explicit contexts return 404. Store published labels separately and require an explicit publish choice; never expose private folder names or IDs by default.
- [x] Preserve what the recipient saw as an encounter snapshot. Proposed snapshot fields are photo reference, published bio and voluntarily published event label; the recipient's own Folder/Interaction still determines where they met. A later global profile change must not rewrite earlier encounters.
- [x] Define avatar derivation/overrides in the existing Person recomputation path; one human remains one row across event presentations. A person's current appearance and an older encounter snapshot are separate facts.
- [x] Use owner-supplied HTTPS photo URLs with explicit publication, no automatic Google photo, no base64 image arrays and no new SDK. Upload/storage decisions remain future work.
- [x] Validate public HTTPS photo hosts, credentials, fragments and length; omit referrers, provide image-failure fallback and bypass service-worker caching for external photos. Explain that disabling a card cannot revoke an external photo URL or a recipient's saved copy.
- [x] Verify independent base card, inactive explicit event links, event switch, stable QR, private event label, two recipients, earlier snapshots, same durable profile identity across personas, missing photo and disabled/rotated links. Restart the server after schema changes.

**Pass:** owner can publish a face/bio for an event and the recipient saves that introduction in the existing encounter history. URL tokens remain transport. Approved stable profile IDs recognise a card across events and rotations; source-less name-only identity retains its documented limitation.

## 6. Verification and rollout

- [x] Run targeted pure suites, then `npm test`, `npm run lint`, `npx tsc --noEmit` and `npm run build`. Record actual results rather than reusing historical counts.
- [x] Reuse `scripts/diag-contact-identity.ts`, `diag-people-spine.ts`, `diag-people-write-path.ts`, `diag-contact-flow.ts` and `diag-api-auth.ts` as relevant. Inspect their effects first: write-path/contact-flow diagnostics create then clean fixtures and are not read-only. Run fixture checks against a disposable test database, never silently against production.
- [x] Use an isolated verification server/dist directory and inspect production service-worker behaviour. Keep `DEV_LOGIN` local only; a real Google account swap is a separate browser verification step when needed.
- [x] Inspect rendered People, card, public card, scanner and folder flow at 390px and desktop. Measure actual hit targets and horizontal overflow; preserve the shared keyboard-focus/reduced-motion primitives and bottom-nav clearance. Keep browser evidence scoped to what was exercised.
- [x] Update the existing architecture/design owners when a decision actually changes; do not create another PRD or general architecture document. Record measured traps in `CLAUDE.md` without shortening existing warnings.
- [x] Commit only explicitly owned files on an implementation branch/worktree. Preserve unrelated work. Do not push or deploy without Rahul's approval.

## 7. Deliberate exclusions

No Hobnob backend integration, account migration, public attendee directory, automatic mutual contact writes, event ticketing, registrations, LinkedIn scraping, OCR/voice capture, new relationship-strength score or automatic messaging. Follow-up drafting, merge, tags and export already exist and should remain one implementation each.

The implementation uses owner-supplied HTTPS photo URLs, base/event-specific public links and saved
encounter snapshots. File uploads remain deferred. The signed-in reference pass, no-event capture,
link controls and approved stable identity are recorded in the current comparison report and §9 of
the architecture owner; they supersede the earlier public-only evidence boundary above.
