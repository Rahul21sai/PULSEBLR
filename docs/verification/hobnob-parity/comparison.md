# Hobnob functional comparison — verified 27–28 October 2026

This pass used the user's authorised signed-in Hobnob session, anonymous public cards, captured
client scripts analysed with REA, and an explicitly approved temporary event. The prior integration
was based on public marketing/authentication screens; this pass corrects that evidence boundary.

## Reference observations and resulting changes

| Function | Verified Hobnob behaviour | PulseBLR implementation |
| --- | --- | --- |
| Base card | Base profile and base QR stay independent of the active event. Observed while the temporary event was active and had a distinct bio. | Corrected the earlier active-event inheritance: base projection and base QR now always use base fields. |
| Event links | An explicit `?event=...` card retained the test bio after the original event was made active again. | Published event presentations have stable, unguessable context links; switching the active event does not replace their content. |
| QR payload | Actual screenshot pixels decoded to different base and explicit-event URLs. | The selected URL drives QR, copy, download and native Share. The scanner preserves and resolves the event parameter. |
| Profile links | Signed-in editor has Instagram and add/remove named Label + URL controls. | Added normalized Instagram and up to 20 safe named links in editor, public card, saved snapshot, person details and vCard. |
| Bio | Base/event editor uses textareas. Downloaded inactive-event vCard included the event bio in NOTE. | Multiline bio controls and validation; the selected published bio is exported as an escaped vCard NOTE. Private notes are not exported. |
| Event creation | Name/date/photo/bio form. Creating the approved event automatically activated it. | Inline personal event creation, private preview/save, explicit publish/activation, event-code sharing. Publication remains explicit rather than automatic. |
| Directory without an event | Captured client code offers Create event & save or Just save them when server state says no active event. | Added explicit event-free capture with an owned implicit context; stored Contact.folderId stays required and offline replay remains idempotent. |
| Create next event during capture | The reference directory's create-event branch exists even when no active event is selected. | Shared folder picker now offers creation alongside existing folders, rather than only on an empty account. |
| Anonymous visitor | Initial signup invitation can be dismissed; vCard download is public, directory saving requires authentication. | Public download stays anonymous; sign-in-to-save returns to the exact card and event context. |
| Phone contact file | Actual event vCard contained its bio and the canonical base-profile URL. | Public vCard includes selected bio, published channels and canonical base URL; unpublished phone remains absent. |
| Context recall | Directory copy promises people filed where they were met. Client submits card-owner username and optional owner-event slug. | Private list/detail retain owned manual-folder labels, distinguish no-event records, and link to saved folders after corpus events are pruned. |
| Card-owner identity | Directory client saves a registered card owner. Reference server deduplication rules remain unobserved. | Rahul approved a separate stable public profile identifier. Captures of one profile retain one recipient-owned Person across event/name/channel/URL changes; different equally named profiles stay distinct. |

Public profile counters and the exact server-side assignment of directory records were not inferred
from an empty directory or client code. The registered-owner save payload is observed; server
deduplication/update semantics require a separate two-account reference test and are not claimed.

## Evidence

The signed-in reference session evidence is stored with the local test records.

## Deliberate differences

- Photo URLs remain the selected first version; uploads/storage were explicitly deferred by Rahul.
- PulseBLR retains its existing authentication and unguessable card URLs instead of adding another
  account system or public username enumeration.
- Event publication and phone visibility remain explicit privacy choices. Private folder names
  are never automatically copied to the public event label.
- The existing Person/Contact/Interaction history and private notes remain intact; no automatic
  writes into another participant's directory were added.
- Stable card-profile identity was approved on 28 October and implemented to prevent name-only
  ambiguity across cards and rotations. The privacy tradeoff and immutable-source contract are in
  `docs/superpowers/specs/2026-10-27-stable-card-identity-proposal.md`.

Exact parity is not claimed for those deliberate differences or
unobserved server-side reference behaviour. Local verification results are recorded separately
from reference observations.

## Local verification

All database checks use synthetic accounts in the isolated `pulseblr_hobnob_20261027` database.
The shared preflight proves that the local API reads a fresh canary from that exact database before
sign-in or mutating requests. The existing `local-review` preview account is preserved.

- Stable publication identity diagnostic: **30/30**, including parallel first reads/publications,
  enabled legacy anonymous initialization, rejected-read nonmutation, rotation/edit races,
  same-name separation, recipient isolation, replay and identity immutability.
  See `stable-card-identity.json` and `scripts/diag-stable-card-identity.ts`.
- Browser source metadata: **4/4**, including actual IndexedDB replay of a reviewed capture while
  its publisher URL returns 404, preserving source ID/clientId without another publisher lookup.
  This uses mocked local responses; see `stable-source-browser-qa.json`.
- Source resolver live regressions: **14/14**, including legacy LinkedIn adoption, weak-name
  exclusion, concurrent source claims/replay, canonical counts, conflict review/dismissal and
  immutable metadata. A first pass exposed null-field synthesis in a legacy upsert; the final
  absence predicate fixed that and the fresh rerun passed. See `source-core-regressions.json`.
- Merge handoff: **14/14**, with deterministic barriers before and after the loser marker,
  single-met replay repair, original source claims and reversible capture ownership. Temporary
  wrappers exist only in the diagnostic process and are restored. See `merge-handoff-qa.json`.
- Offline account ownership: **6/6** with real Chromium IndexedDB and mocked HTTP after an observed
  failing run. Unknown-owner saves perform no request/write and retain the reviewed form; a save
  started by A stays stamped A after a deferred failure during an A-to-B account switch. B cannot
  drain those new records. Existing unstamped legacy migration remains supported under a known
  owner. See `outbox-ownership-green.json` and `scripts/diag-outbox-ownership.js`.
- Card/recall/privacy diagnostic rerun after identity integration: **115/115**.
- No-event diagnostic rerun after canonical repeat grouping: **34/34**.
- Repeat-identity regression diagnostic: **6/6**, covering retained weak-name aliases, canonical
  pasted LinkedIn URLs, cross-recipient exclusion and deduplication of the same pruned event across
  Contact/Tracker stores. Its only writes are four collections under two dedicated synthetic IDs;
  no Event rows are written or deleted. See `repeat-card-identity.json`.
- Existing contact-flow diagnostic: **ALL CHECKS PASSED**, including offline folder sync,
  idempotency, CSV/vCard export, cross-user denial and public intake revocation.
- Full pure-function suite: **2,023/2,023 across 70 suites**. Bare TypeScript passed; full ESLint
  passed with zero errors and one existing custom-font warning at `app/layout.tsx:112`.
- Production Webpack build passed, including generated route-type validation and **87/87** static
  pages. Anonymous API/page authentication diagnostic completed with every probe passing.
  A concurrent standalone type-check initially encountered generated files being replaced by the
  build; the final standalone check ran sequentially after the build and passed.

Browser evidence retains the failing runs as well as successful reruns. `event-retry-red.json`
reproduces the lost-response bug; the mobile/desktop green reports prove recovery without adopting
an unrelated pre-existing event. The multiline probe also retained a timeout at `fill-new-event`
before creating any event; `event-retry-multiline-green.json` is its completed successful rerun,
including persisted multiline bio and escaped vCard NOTE. Expected failed image/network fixture
responses are listed explicitly in those reports rather than counted as application errors.

Physical phone-camera capture, real Google OAuth and a two-account Hobnob directory backend test
remain unverified. Photo upload/storage remains explicitly deferred. No push, merge or deployment
has been performed.
