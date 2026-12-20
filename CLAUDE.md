# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

> **START AT [`docs/CONTEXT.md`](docs/CONTEXT.md).** It is a one-screen index mapping the four
> questions — what are we building, how should the agent work, how should it look, how should it
> connect — to the single file that owns each answer. It exists so the answer to "where is that
> decided" is never a search, and so nobody adds a `PRD.md` or `DESIGN_SYSTEM.md` beside documents
> that already own those concerns. Read it before this file; read this file before changing code.

> **Next.js version warning (from AGENTS.md, repeated because it governs almost every change here):** This repo pins Next.js `16.3.4` (exactly, no caret), which has breaking changes from older releases. Before writing any Next.js code, read the relevant guide in `node_modules/next/dist/docs/` and heed deprecation notices. Notably, route protection lives in **`proxy.ts`** at the repo root (this version's middleware equivalent) — there is no `middleware.ts`, and route-handler `params` is a `Promise` you must `await`.

> **Why it moved off 16.2.9 (2026-08-23):** `npm audit` reported 9 vulnerabilities, and two mattered
> here — a **critical `next-auth` fail-open on existence-based auth checks** (which is exactly what
> `requireUser()` is), and a **high `next` Middleware/Proxy bypass in App Router**, which is
> `proxy.ts`, this app's route protection. `next@16.2.12` cleared all nine of Next's own advisories;
> `16.3.2` additionally cleared the transitive `postcss` and `sharp` ones. `next-auth@5.0.0-beta.32`
> pins the patched `@auth/core@0.41.3`. Peer requirements are byte-identical between 16.2.12 and
> 16.3.2 (same React range), `proxy.ts` and the awaited-`params` convention are unchanged in the
> bundled docs, and the full suite passes. Versions are
> pinned exactly on purpose — `npm install` rewrites them to carets, which would let a future
> install drift off the pin this warning exists to protect. Use `--save-exact` when you must bump.

> **AND WHY IT MOVED AGAIN, 16.3.2 → 16.3.4 (2026-09-10). DO NOT TRUST A DATED `npm audit` CLAIM IN
> THIS FILE — RE-RUN IT.** The paragraph above ended with "**`npm audit` is now 0 vulnerabilities**"
> and that sentence was true on 2026-08-23 and false 18 days later: `npm audit` reported **5, one
> CRITICAL**, against `next` itself — unauthenticated **remote code execution** on Windows-hosted
> servers, and unauthenticated RCE in the **Image Optimization API** via AVIF.
>
> **Nothing drifted.** Verified before concluding it: the lockfile diff contained no `-version` line
> at all, so no installed version had changed. These were newly *published* advisories against the
> versions already pinned. That is the general lesson worth more than the bump — a vulnerability
> count is a claim with a timestamp, and an audit statement in a document ages into a false
> reassurance that stops the next person from checking.
>
> Production is Linux on Vercel, so the Windows RCE reached the **dev server on this machine**
> rather than the deployment. The AVIF one is harder to wave away than it first looks: this app
> deliberately uses a plain `<img>` rather than `next/image` and sets no `remotePatterns`, so the
> Image Optimization API *should* be unreachable — but "should be unreachable" is precisely the
> reasoning that left `GET /api/sources` open because `requireAdmin` happened to be imported in the
> file. Both conventions re-checked in the bundled 16.3.4 docs: `proxy.ts` is still the middleware
> equivalent (`01-getting-started/16-proxy.md`) and `params` is still a `Promise`.
> `eslint-config-next` moved in lockstep, and `npm audit fix` (no `--force`) cleared the three
> remaining transitive build-time advisories. **0 vulnerabilities as of 2026-09-10 — re-run it
> rather than believing this sentence.**

## Commands

```bash
npm run dev          # start dev server (http://localhost:3000)
npm run build        # production build
npm run start        # serve the production build
npm run lint         # eslint (flat config: eslint.config.mjs)
npm test             # vitest, pure functions only (tests/); npm run test:watch to iterate
npm run scrape       # full pipeline → MongoDB (~5-10 min, ~700 upstream requests)
npm run send-digest  # generate + email the daily digest via Gmail SMTP or Resend
```

`npm run scrape` flags: `--no-llm` (keyword tagging only, fast), `--fast` (skip Eventbrite + the company-page sweep), `--no-prune`, `--only=district,hasgeek` (run just those source ids).

> **`--only` forces pruning off, and that is load-bearing.** `pruneStale()` deletes any past
> event no source has reported for a week. The sources that did not run cannot report theirs,
> so a partial run must never reach the pruner. The 7-day grace would usually absorb it;
> "usually" is not a guarantee to build a delete on. Source ids: `luma-city`, `luma-calendars`,
> `meetup-city`, `meetup-groups`, `bevy`, `devfolio`, `unstop`, `allevents`, `devevents`,
> `hasgeek`, `fossunited`, `district`, `eventbrite`, `company-pages`.

Verification is **two-tier**, and the tiers have a deliberate boundary.

`npm test` runs **vitest** (`vitest.config.mts`, suites in `tests/`), scoped by that
config's own docblock to **pure functions only** — scoring, dedup and identity keys, the
taxonomy, the search filter, the SSRF guard, QR payload parsing, CSV escaping, request-body
validation for the tracker write path, and the two city gates (`geo.test.ts` characterises
`isBengaluru`/`resolveArea`; `off-city.test.ts` pins `offCityReason`). Nothing there touches
MongoDB or the network.

> **`tests/off-city.test.ts` is mostly NEGATIVE cases, and that is the point.** A false
> positive in the off-city gate does not mis-tag an event, it deletes it before storage, and
> no re-scrape recovers it because merging only ever fills gaps. So the suite pins the things
> that must **survive**: `city: 'BENGALURU'`, `city: 'Karnataka'`, the suburb `Hebbagodi`, an
> empty `{}`, Delhivery against `\bdelhi\b`, Goan against `\bgoa\b`, Mysore **Road**, an
> RCB-vs-CSK screening, and a Bengaluru meetup whose description names five other cities. It
> also pins the `RawEvent` → gate seam, where every field is optional and a rename would
> silently stop matching rather than fail.

> **`tests/scan-decode-e2e.test.ts` is the exception worth knowing about.** It encodes real QR
> PNGs with `qrcode`, decodes them through the production `zxing-wasm` engine, and runs the result
> through `parseScanPayload` — so it proves the whole chain rather than just the parser's string
> handling. It still needs no database, server or network (the `.wasm` loads from the installed
> package), which is why it belongs here. It is also the regression guard for the scanner
> dependency: if a `zxing-wasm` build ever ships a `.wasm` that cannot load, this fails loudly
> instead of the scanner silently finding nothing on a phone at an event.

Everything with a database or a server behind it is covered by the read-only
`scripts/diag-*.ts` family (below), which is how most claims in this document were
verified. Duplicating those as unit tests would only produce slow, flaky copies.

> This paragraph previously said "there is **no test runner** configured — no `test`
> script and no test files exist". That was stale and actively misleading: it caused a
> pure-function parser to be planned as a diag script when it belonged in `tests/`. If
> you are about to assert what tooling exists, read `package.json` rather than this file.

> **RESTART `npm run dev` AFTER ADDING A FIELD TO AN EXISTING MODEL.** Every model uses the
> `mongoose.models.X || mongoose.model('X', schema)` guard, which is required for hot reload —
> but it also means a model registered BEFORE your schema change keeps its old schema for the
> life of the dev server. Mongoose then silently drops writes to the new path: no error, the
> in-memory document even shows the value, and only the database disagrees. This cost real time
> during the scan work — adding `User.card` looked like a persistence bug for twenty minutes,
> and a fresh `tsx` process proved the code was correct all along. A brand-new model
> (`Folder`, `Contact`) registers on first use and is unaffected; it is only fields added to
> models the running server has already touched.

### Diagnostics and maintenance (`scripts/`, run with `tsx`)

| Script | Purpose |
| --- | --- |
| `probe-sources.ts` | Probes ~38 candidate event endpoints, reports which return machine-readable data. Read-only. |
| `probe-round2.ts` / `probe-round3.ts` | Drill into viable sources: pagination, detail endpoints, auto-discovery. Read-only. |
| `test-adapters.ts` | Live smoke test of every adapter with field-coverage percentages. No DB writes. `--all` for the slow sources. |
| `diag-events.ts` | What the feed actually contains: counts by source/category/area, field coverage, duplicate clusters. |
| `diag-search.ts` | Text-index health and search-term hit counts. |
| `check-llm.ts` | Which LLM providers are configured, whether their credentials work, and end-to-end tagging latency. |
| `check-nvidia-models.ts` | Times candidate NVIDIA models so `NVIDIA_MODEL` is chosen from evidence. |
| `retag-events.ts` | Re-tag stored events with the LLM, **replacing** categories. `--ongoing`, `--all`, `--limit N`, `--dry`, **`--inconsistent`** (only documents whose two "tech" signals contradict each other — usually the right flag; see the warning under §3). |
| `migrate-events.ts` | Backfill documents written before `clusterKey` / `lastSeenAt` / `isTechEvent` existed. Its junk-stub `deleteMany` is scoped to `createdByUserId: { $exists: false }` — see the user-events note below. |
| `cleanup-implausible.ts` | Delete evergreen adverts and impossible date ranges. Scoped to scraped events only: a date typo in a hand-entered event is the user's to fix, not a maintenance script's to delete. |
| `cleanup-non-bengaluru.ts` | Delete stored events that are not in Bengaluru. The stage-5c gate stops new ones arriving but filters the incoming batch only — it never queries the collection, so everything that got in before it existed stays in the feed forever. Selects on **the gate's own `offCityReason()`**, imported not mirrored, so it judges `city` / `venue` / `address` / **`title`** and **never the description** — deleting on "lessons from our Chennai rollout" would be the tagger's `\bpm\b` over-match with a DELETE attached. Online events **are** judged (see below); `--keep-online` restores the old exemption and names the rows it spares. Skips any event a user has **tracked** or built a **`Folder`** for, sparing outright rather than repointing, and **excludes hand-entered events at selection** (a user's own event may legitimately be in another city). **Destructive** — dry by default, `--apply` to write. |
| `backfill-companies.ts` | Recompute `Event.companies` from the registry. Run after editing it. |
| `diag-organizers.ts` | Which hosts and known companies appear in the corpus. |
| `diag-overtagged.ts` | Documents with more categories than the tagger emits. `--fix` / `--trim`. |
| `probe-company-discovery.ts` / `probe-company-overlap.ts` | Prove whether a platform's company search is real or a generic fallback. |
| `probe-luma-handles.ts` | Verify which `luma.com/<handle>` calendars exist, to seed them. |
| `probe-bevy-tenants.ts` | Test candidate Bevy hosts for a real `/api/search/event`. Run before adding to `BEVY_HOSTS` — 36 candidates yielded only 5. Read-only. |
| `probe-event-microsites.ts` / `probe-microsites-round2.ts` | Why per-event company microsites (aws-experience.com and friends) cannot be scraped. Read-only. |
| `test-new-adapters.ts` | Smoke test for `devevents` and the expanded Bevy tenant list. No DB writes. |
| `test-tagging.ts` / `test-claude.ts` | Tagger and Claude gateway credential checks in isolation. |
| `migrate-categories.ts` | Map stored events from the retired 32-category taxonomy onto the current 22 via `CATEGORY_MIGRATION`. `--dry`. |
| `backfill-connection-score.ts` | Recompute `Event.connectionScore`. Run after editing the weights. |
| `cleanup-sources.ts` | Delete stale legacy `Source` rows that no adapter can ever scrape again. |
| `diag-clusterkey.ts` | Find documents missing `clusterKey` and show what the generator produces for them. Read-only. |
| `diag-clusterkey-selfheal.ts` | Assert that a document stripped of `clusterKey` repairs itself on save. |
| `diag-hook-order.ts` | Proves `pre('validate')` runs before required-field validation and `pre('save')` does not. Scratch collection only. |
| `diag-dupe.ts` / `diag-tagquality.ts` | Duplicate clusters, and how many events carry LLM vs keyword tags. |
| `diag-keyword-tagging.ts` | Asserts `keywordTagging()` still classifies. Exits non-zero on regression — see the `\b` warning below. |
| `diag-breaker-scope.ts` | Asserts the provider circuit breaker survives across `tagEvents()` calls and that a 401/403 retires a provider on the **first** rejection — for the SDK-based Anthropic tier as well as the two OpenAI-compatible ones. Points every provider at a local stub server; no credentials, no outbound network, no DB. Measured 5 doomed requests where the per-call breaker made 18. |
| `diag-seed-integrity.ts` | Duplicate company names, name/alias collisions, duplicate seed handles, over-confident `strength`. Run after editing the registry or a seed list. |
| `diag-api-auth.ts` | Hits every mutating endpoint signed-out and asserts 401/403/503, every public one and asserts 200, and every protected page and asserts a 307 to `/login`. Needs a dev server. Run after touching any route. |
| `diag-event-visibility.ts` | Does the daily digest leak another user's **private** events? Seeds a private and a pending event owned by user A, then asserts user B's digest excludes both while A's includes them, and that neither venue marker appears anywhere in B's payload. **Both directions matter** — a guard that returns nothing passes every leak test and empties the digest for everyone. Write-then-delete fixture in a `finally`; needs a DB, no server, no sign-in. Exits non-zero on regression. |
| `diag-admin-stats.ts` | Asserts the invariants `/admin` relies on (source buckets sum, `tech <= upcoming`, non-empty breakdowns). Read-only. |
| `diag-ssrf-guard.ts` | Asserts the SSRF guard blocks metadata IPs, loopback, private ranges, v4-mapped IPv6, decimal-encoded IPs and non-http schemes. No network calls. |
| `diag-tracker-flow.ts` | Drives the whole tracker signed-in via the dev-only provider: create, kanban moves, record a person, follow-up complete, cross-user isolation, and **that bad input is a 400 which names the field and leaks no Mongoose wording** (invalid and lowercase `status` on both POST and PUT, a malformed `eventId`, a nameless connection, a non-JSON body, then a read-back proving no rejected write was a partial update). **Writes then deletes** its own rows. Needs a dev server with `DEV_LOGIN=true`. |
| `diag-contact-identity.ts` | Asserts the `Contact.contactKey` / `Folder.slug` derived-key hooks: that they run on `pre('validate')` (so a document that never supplied the key still validates), that the key upgrades when a LinkedIn slug arrives later, and that a legacy document self-heals. Read-only, **no DB and no server** — Mongoose runs document middleware in process. |
| `diag-contact-flow.ts` | Drives the whole scan feature signed-in: create a folder, reject a duplicate name, **replay a `clientId` and assert exactly one contact**, drain the offline outbox (including a folder that only existed offline, and one bad record that must not fail the batch), upgrade a `nm:` key to `li:`, export CSV and assert the formula escaping and `no-store`, mint and revoke a public intake token, and eight cross-user isolation refusals. 48 checks. **Writes then deletes** its own rows. Needs a dev server with `DEV_LOGIN=true`. |
| `migrate-connections-to-contacts.ts` | Move people out of `TrackerEntry.connections[]` into the `Contact` collection, one folder per event. Idempotent (deterministic `migrated:<entryId>:<index>` clientIds) and non-destructive — the legacy array is left in place, and `phase6.ts` reads both stores while suppressing the overlap. **Dry by default**, `--apply` to write. Verified end-to-end against a seeded legacy fixture, which is the only way to test it: a dry run over 0 rows never reaches the `.populate('eventId')` and so hid a `MissingSchemaError` for the unregistered `Event` model. |
| `backfill-contact-companies.ts` | Recompute `Contact.companies` / `isTargetCompany` using the same `deriveContactMeta()` the write path uses. Run after editing the registry, the resolver, or a user's target list. **Dry by default**, `--apply`. |
| `migrate-folder-clientid-index.ts` | Replace `folders.userId_1_clientId_1` with a **partial** unique index. Needed because the sparse compound version capped every user at ONE folder — see the warning under §9. Idempotent, reports the row counts it is unblocking. **Dry by default**, `--apply`. |
| `copy-wasm.js` | Copies the ZXing reader wasm into `public/wasm/`. Plain JS, run by `postinstall`. See §9 for why self-hosting is mandatory. |
| `diag-dev-login.ts` | Truth table proving the dev-only sign-in cannot activate in production. No network. |
| `probe-district.ts` / `-round2.ts` / `-round3.ts` | How District went from "dismissed" to the city-breadth source. Round 1 starts at robots.txt instead of guessing paths; round 2 follows the events sitemap; round 3 measures what fraction are REAL dated events versus always-on attractions, and whether the slug can pre-filter the fetch list. Read-only. |
| `test-district.ts` | Live smoke test: pins `districtSlugDate()` against the real slug forms, then asserts the scrape returns dated Bengaluru events with no evergreen listings. Exits non-zero on regression. No DB writes. |
| `diag-district-precision.ts` | Asserts District did not cost tech precision — prints every District row flagged `isTechEvent` so each is judged by eye, not by an aggregate. Read-only. |
| `probe-heapheaphurray.ts` / `-hhh-round2.ts` / `-round3.ts` / `-round4.ts` | Recon on `events.heapheaphurray.com`, a direct competitor ("Tech Events in India"). Kept because the rounds narrow rather than repeat: round 1 separates the PRODUCT question from the SOURCE question, round 2 gets the data and the IA, round 3 finds every event `url` points **off-site** to lu.ma / devfolio — both of which we already scrape, so it is a different *selection* over the same supply, not new supply — and round 4 reduces the whole site to the two Bengaluru events we lacked. Verdict: do NOT scrape it — its upstreams are Luma and Devfolio, which this app already scrapes directly, so it is a different SELECTION over supply we have rather than new supply. The long write-up is a local working note and is gitignored; everything load-bearing from it is in this file. Read-only. |
| `verify-hhh-calendar.ts` | The seed gate applied to the one candidate that audit produced: fetch the Luma calendar with the **production** mechanism and seed it only if it returns upcoming events. Read-only. |
| `probe-hardware-bodies.ts` / `-round2.ts` | Hardware via the PROFESSIONAL BODIES rather than the consumer platforms: IEEE vTools, IEEE Bangalore, IESA, SEMI, Hackster, IISc, IIIT-B. Round 2 follows the leads round 1 was too quick to dismiss (a `tribe_events` route answering 200 means the plugin is installed, not that events exist). Read-only. |
| `diag-hardware-vocabulary.ts` | Asserts the Hardware/Robotics floor recognises `vlsi`/`verilog`/`risc-v`/`asic` AND still refuses the ambiguous near-misses. **The negative half is the important half** — a widened regex fails by over-matching, which no aggregate count reveals. Exits non-zero on regression. |
| `diag-hardware-corpus-delta.ts` | Runs the OLD and NEW hardware patterns over the live corpus and names every newly-matched event, so over-matching is caught against real scraped copy rather than synthetic titles. Read-only. |
| `diag-tech-consistency.ts` | Do the app's TWO definitions of "tech" agree — `isTechEvent` (what `techOnly` filters on) versus membership of `TECH_CATEGORY_NAMES` (what the rail counts)? Reports both directions separately, because one is recall loss and the other precision risk. Read-only. |
| `diag-retag-preview.ts` | Would re-tagging FIX the mis-tagged events or just churn them? Re-tags a targeted sample plus controls and prints old → new, writing nothing. Run this before any bulk retag — the controls matter more than the broken ones. |
| `diag-gamingxr-leak.ts` | Leisure gaming leaking into the tech feed through `Gaming/XR`, the one tech category whose everyday sense is a leisure activity. Read-only. |
| `diag-coaching-leak.ts` | Training-institute course adverts in the tech feed, and what `connectionScore` gives them. Read-only. |
| `diag-flagship-events.ts` | Are the marquee Bengaluru tech events (IndiaFOSS, droidCon, GIDS, Open Source India …) actually IN the default feed? Checks **by name**, because a rising total does not prove the right things are present. Read-only. |
| `retag-category.ts` | Re-tag a SUBSET, replacing categories. By category name, for when a category has gone bad; or **`--match=<title regex>`** for when a category is being *missed* and the documents carry no marker to select on. `--dry`, `--all`. |
| `diag-scorecard.ts` | **The product scorecard as measurements, not estimates.** Each dimension is a criterion a query decides. Two rules keep it honest: CAPABILITY and SUPPLY are never averaged (hardware is externally capped, so mixing it with a code metric hides what you can act on), and no dimension scores itself on a proxy that cannot fail. Ratios with a denominator under 10 are printed but **not judged** — a supply cap must not be reported as a code defect. Exits non-zero only on a capability shortfall with enough evidence to call it one. |
| `diag-source-caps.ts` | Are the per-run caps silently dropping discovered sources? This is what found 80 of 200 Meetup groups being skipped on every run. Read-only. |
| `diag-calendar-consistency.ts` | Do the calendar's **dots** and its **day panel** agree, day by day, for a whole month? They share `buildEventFilter()`, so the only thing that can drift is the multi-day expansion the aggregation does and the list does not — and its bound must match the list's `spanning` lookback, which is a DIFFERENT number (see the note in §7). Reports the two failure directions separately: dot > panel is a square advertising events the panel cannot show, dot < panel is the grid under-reporting. Takes any number of `YYYY-MM` months, defaults to the current IST one. Read-only, needs a dev server, no sign-in. Exits non-zero on any mismatch. |
| `diag-offcity.ts` | Replays the real `offCityReason()` predicate over the stored corpus and **names every row on both sides** — the rejects and the spares — so the gate's false positives can be argued with rather than trusted. Run it after touching the gazetteer. Read-only. |
| `diag-meetup-geo-leak.ts` | Proves the Meetup adapter's city guard **cannot reject anything** (its `=== false` is unsatisfiable, because `isBengaluru`'s only text-driven `false` sits inside `if (location)` and ICS emits no LOCATION), and measures what got in: 23 of 886 upcoming events, 19 in-person, 9 in the default tech feed. Read-only. |
| `diag-city-spelling-dupes.ts` | Does cross-source dedup survive **Bangalore** vs **Bengaluru**? **Suspected bug, DISPROVED, and the mechanism is what closes it** — not the count. `normalizeTitleForMatch()` (`lib/scrapers/core/text.ts`) lists `bangalore`, `bengaluru`, `blr` and `india` in `NOISE_WORDS` and **deletes** them before building the key, so two titles differing only by the city word are structurally incapable of producing different keys. Measured 2026-08-24 for confirmation: identical keys (`founders running club\|2026-08-30`), 0 of 1237 upcoming events in a spelling-caused duplicate group. **One real edge:** line 71 falls back to the **un-stripped** title when noise-stripping empties it, so a title that is *only* a city plus noise words — `"Bangalore Meetup"` vs `"Bengaluru Meetup"`, the source's own example — does NOT collide. Re-run after touching the normalizer; a non-zero count is a normalizer regression, not a cleanup job. Read-only. |
| `diag-tag-supply.ts` | Could `Event.tags` back a topic-tag facet? **No, and that is the finding** — 32 of 1212 upcoming events carry any tag, only 8 of 334 tech ones do, and there are six distinct values in the whole corpus. A tag facet would have to be GENERATED by the tagger; the harvested supply is not there. Read-only. |
| `diag-cap-victims.ts` | Which specific named handles the old cap dropped, and which the new ordering rescues. Read-only, does not scrape. |
| `diag-tech-fp.ts` | Tech-feed false positives **with the organiser and description head**, plus how many land on the first 20 — because the default sort is soonest, so 2% of the corpus can be 10% of what a user sees. A count is not a ranking. Read-only. |
| `diag-design-tokens.ts` | **Is the design system in effect in a BROWSER, or only in the source?** Reads the resolved `font-family`, the nine palette values, the seven `.ty-*` steps, the spacing tokens and the structure primitives out of a real Chromium, then judges them against the specification. Exists because every failure here is silent: a literal family name in `--font-sans` falls through to `system-ui` with no error (this shipped), a `.ty-*` rule that did not compile still renders readable text, and an undefined custom property makes its whole declaration invalid at computed-value time so `padding: var(--s-4)` becomes `0px`. **Two controls that must fire** — a paper-on-white contrast pair, because a probe here once returned exactly `1.00` for 22 categories from a parser bug reading as a clean result, and an undefined `.ty-` class, which must not coincidentally match a step. Also asserts the SEMANTIC face split (serif = the city's content, sans = the product's voice) rather than merely that both faces loaded. Read-only; needs a dev server, no sign-in, no DB. `PB_BASE=... npx tsx scripts/diag-design-tokens.ts [/route ...]`. Exits non-zero on any contradiction. |
| `diag-deploy-readiness.ts` | Every production failure that is **invisible locally**, grouped by consequence and stating what BREAKS rather than naming a variable. Detects a dev environment and reports `DEV_LOGIN` / localhost `NEXTAUTH_URL` as "set this on the host" rather than as failures — they are correct locally. No network, no DB; safe in CI. |
| `diag-company-leak.ts` | Where an ambiguous company name came from on an event that is not that company's. Prints every field and says whether the attribution is justified, stale, or absent from the document entirely. Read-only. |
| `diag-recent-writes.ts` | What was written in the last N minutes, and whether it carries the keyword-tagging fingerprint (`tagConfidence` exactly 0.6). Reports; does not judge — the floor is often right. Read-only. |
| `probe-attended-sources.ts` / `probe-attended-round2.ts` / `probe-attended-round3.ts` | Probe the platforms named in the user's attendance history. Round 2/3 drill into the leads. Read-only. |
| `verify-attended-seeds.ts` | The gate before a seed is added: fetches each candidate with its production mechanism and keeps it only if it returns **upcoming** events. Read-only. |
| `probe-seed-candidates.ts` | FOSS United sitemap shape, Luma handle → calendar id, and Meetup name → slug resolution. Read-only. |
| `probe-india-platforms.ts` / `probe-india-ticketing.ts` | Survey of Indian event platforms (Konfhub, Townscript, District, 10times, HasGeek…). Read-only. |
| `diag-attended-coverage.ts` | Checks the user's own communities are present **by name** — a rising total does not prove a seed worked. |
| `diag-legacy-docs.ts` | Groups pre-migration damage by creation date. This is what identified the stale cron as the writer. |
| `diag-seed-dupes.ts` | Full dedup identity of a suspected duplicate pair, so "why didn't clustering catch this" is answerable. |
| `cleanup-duplicate-clusters.ts` | Collapse documents sharing a `clusterKey`; keeps the most complete, repoints `TrackerEntry` rows, gap-fills only. Hand-entered events never enter a cluster group — their `clusterKey` is owner-namespaced AND the `$match` excludes them, because either outcome here is data loss (the user's event deleted, or the PUBLIC one deleted in favour of a row only one person can see). **Destructive** — dry by default, `--apply` to write. |
| `cleanup-past.ts` / `cleanup-seed.ts` / `cleanup-dryrun.ts` | Older one-off cleanups, kept for reference. `cleanup-past.ts` is scoped to scraped events only. |

> **RESOLVED 2026-09-06 — the off-city backlog is gone, and `--apply` was never needed.** Measured
> today: `cleanup-non-bengaluru.ts` dry-runs at **0 rows** over 1308 stored events, and
> `diag-offcity.ts` reports `gate rejects across ALL rows 0` with `no off-city row is in the tech
> feed at all`. Both agree, and each computes it independently — the cleanup selects on
> `offCityReason()` while the diagnostic ranks through `buildSort('connections')`.
>
> **It drained on its own, exactly as the paragraph below predicted.** The backlog was 39 rows on
> 2026-08-24, including `KONG API + AI Summit 2026` (`city: Los Angeles`) sitting at #2 in the tech
> feed. Every one was frozen — a rejected re-sighting never refreshes `lastSeenAt` — so `pruneStale()`
> removed each a week after its own start date. Twelve days later they are all past that line.
>
> Keep the note below anyway. "They drain **after** being shown" is the cost that was actually paid
> here: those rows WERE in the feed for the fortnight it took, and the only reason waiting worked is
> that nobody minded. A future backlog of the same shape should be applied, not waited out.
>
> Why waiting is not a strategy: rejecting a re-sighting stops `lastSeenAt` refreshing, so each
> stored row is **frozen** — a later scrape can no longer correct or cancel it — and `pruneStale()`
> only removes it a week after its own start date. They drain **after** being shown.

> **WHY THE CLEANUP SELECTS ON `offCityReason()`, AND WHY IT JUDGES ONLINE EVENTS.** Both were
> defects, fixed 2026-08-24; this records the evidence, because both look like things a later
> "simplification" would undo.
>
> It used to condemn on `isBengaluru(...) === false`, which is a different question from the one
> stage 5c asks. `isBengaluru` reads `city` for a POSITIVE match only, then builds its `location`
> string from **venue + address alone** — `city` is not in it — and only `if (namesOther) return
> false` can condemn. So it can never reject on `city`: `Los Angeles`, `San Francisco`, `Chennai`
> and `Mysuru` all return `null`, which the cleanup correctly kept. `OTHER_STATE_HINTS` is
> other-**state** only on top of that, so `city: 'Mysuru'` matches no hint and no Bengaluru
> pattern. Measured against live Atlas, same corpus, same moment:
>
> | | all stored | upcoming | of those, tech |
> | --- | --- | --- | --- |
> | `isBengaluru(...) === false` — the old predicate | 21 | **14** | **3** |
> | `offCityReason(...)` — the gate's own | 39 | **29** | **10** |
>
> — 15 upcoming and 7 tech-flagged rows were invisible to it. Compare the **upcoming** figures: the
> old headline `will delete: 21` counted 7 already-past events, which makes the gap look half its
> real size. The switch only ever deletes MORE, never differently — the set of rows the old
> predicate condemned that `offCityReason` spares is **empty**, so it is a strict superset.
>
> Swapping the predicate alone was **not enough**, and this is the half that looks reckless without
> the evidence. The script skipped `format === 'online' || onlineLink` before any geo judgement, so
> four tech-flagged `Chennai - Build Your First AI Agent` rows survived — `format: 'online'`,
> `city`/`venue`/`address` all empty, Chennai in the TITLE only. The series is a natural controlled
> experiment: all **9** upcoming rows are online, geo-empty and `isTechEvent: true`, differing by
> one word of title.
>
> ```
> KEEP                    Bengaluru - Build Your First AI Agent…   ×4
> KEEP                    Build Your First AI Agent…               ×1   (unprefixed → unknown)
> REJECT Chennai (title)  Chennai - Build Your First AI Agent…      ×4
> ```
>
> So the title rule is **necessary** — nothing else distinguishes a Chennai edition from a Bengaluru
> one — and **safe**, because the Bengaluru-evidence veto spares all four siblings and the
> unprefixed row passes as unknown. "Attendable from anywhere" is right for a venue-less event with
> no city signal and wrong when the title names the city it is scoped to. `--keep-online` restores
> the exemption and **names** the rows it spares instead of silently skipping them.
>
> **Do not copy `cleanup-duplicate-clusters.ts`'s referrer handling in here.** That script
> *repoints* `TrackerEntry` and `Folder.eventId` because a surviving twin exists to repoint **to**;
> an off-city delete has no twin, so a dangling soft ref is the correct outcome and the cleanup
> **spares** the referenced row instead. It skips anything a user has tracked or built a `Folder`
> for — a folder means they scanned people there. Both guard paths are asserted with a
> write-then-delete fixture, because zero rows exercise them in production today.

`scrape.ts`, `send-digest.ts` and `seed.ts` back the npm scripts; `load-env.ts` is the
shared `.env.local` loader every script imports first. `generate-icons.js` is plain
JS: `node scripts/generate-icons.js`.

> **The daily cron runs the DEFAULT branch.** `.github/workflows/daily-scrape.yml`
> executes `npm run scrape` from whatever is on `main`, against the same Atlas
> database a local run uses. While improvements sit on an unmerged branch, the cron
> keeps writing documents with the *old* schema — measured 11–18 Aug 2026: 26
> documents with no `clusterKey`, no `connectionScore` and retired categories, one
> small batch per day. Documents without a `clusterKey` cannot match at ingest, so
> they surface as duplicate cards in the feed. If the feed shows doubles, run
> `diag-legacy-docs.ts` before suspecting the dedup logic.

> **Treat commit attribution in this repo as unverified unless you check `git log`.** Six agent
> sessions worked the same tree on 2026-08-24, and at least one had its context compacted
> mid-run — it could attest to 5 of the 10 commits credited to it and no more. Git records the
> same author and committer on all of them, so it cannot distinguish sessions either: any
> session-to-commit mapping in a summary was reconstructed, not observed. Some warnings in this
> file were also written up by a session relaying a measurement another had taken. None of that
> makes the measurements wrong — they were re-run before landing — but "who did this" is the one
> thing here that was inferred, and a confident guess about it is what made a day of
> reconciliation necessary in the first place.

## Environment

Copy `.env.example` → `.env.local`. Required: `MONGODB_URI` (defaults to `mongodb://localhost:27017/pulseblr`), `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`. For optional email delivery set `EMAIL_FROM` and either `GMAIL_APP_PASSWORD` or `RESEND_API_KEY`.

> **`NEXTAUTH_URL` is not optional once deployed.** Auth.js v5 auto-trusts only Vercel. On any other host every `/api/auth/*` route returns 500 with `[auth][error] UntrustedHost: Host must be trusted` — reproduced with `next start` under `NODE_ENV=production`, where `/api/auth/providers`, `/api/auth/csrf` and the Google callback all failed, making sign-in impossible. It is invisible in development because dev mode trusts localhost. `auth.ts` sets `trustHost: true` to fix it and logs an error at boot if `NEXTAUTH_URL` is unset in production, because `trustHost` without a pinned origin lets a spoofed `Host` header into generated links.

> **`vercel.json` MUST NOT contain `//`-prefixed comment keys.** Vercel validates the file against
> a strict schema and rejects any property it does not know, so the import fails before the build
> with `Invalid request: should NOT have additional property '//regions'`. JSON has no comments; the
> reasoning lives here instead:
>
> · **`regions: ["bom1"]` (Mumbai) is not cosmetic.** Every user is in Bengaluru, the Atlas cluster
>   and the whole corpus are India-region, and `lib/format.ts` pins all formatting to Asia/Kolkata.
>   A US default region adds a round trip to every query for no benefit.
> · **There are deliberately NO Vercel crons.** `daily-scrape.yml` and `daily-digest.yml` run
>   `npm run scrape` / `npm run send-digest` directly on a GitHub runner rather than calling an API
>   route — so there is no shared secret to leak and no serverless timeout to fight. A full scrape is
>   5-10 minutes and ~700 upstream requests, far past any serverless limit. This is the thing that
>   makes hosting the app on serverless viable at all.
> · **Never set `DEV_LOGIN` on a deployed environment.** `lib/dev-login.ts` also requires
>   `NODE_ENV !== 'production'`, so it cannot activate on Vercel — but do not rely on one guard.
> · Set env vars in the Vercel project, never in this file: it is committed.

**`ADMIN_EMAILS` is required to use the Settings page** — a comma-separated list of Google account emails allowed to run the scraper and edit events/sources. It fails closed: unset means every admin endpoint returns 503 with a message naming the variable, so a 503 from `/api/scrape` is a configuration problem, not a bug.

LLM tagging cascades **Claude gateway → NVIDIA NIM → direct Anthropic → keyword heuristics**, and every tier is optional — with no key at all the pipeline still runs on keywords.

> **`NVIDIA_MODEL` matters more than it looks.** Verified 2026-08-09: `z-ai/glm-5.2` and `meta/llama-3.3-70b-instruct` are both listed by `GET /models` on a valid key but never respond (>25 s timeout), while `meta/llama-3.1-8b-instruct` answers in ~376 ms. Classification is a small task, so the 8B model is the right fit. Run `scripts/check-nvidia-models.ts` before changing it. The tagger also fails over to a known-good model on its own and trips a circuit breaker after 3 consecutive provider failures (process-scoped — see §3), so a bad config degrades to keywords in seconds rather than adding ~46 s per batch.

> **`{"detail":"Model not found"}` from the Claude gateway usually means the TEMPERATURE is missing, not the
> model.** This is the most expensive error message in the stack, because it sends you to the
> wrong place: you check `CLAUDE_GATEWAY_MODEL` against `GET /models`, find it present and correct, and
> conclude the catalogue is lying. Measured 2026-08-24 against the live endpoint with
> `claude-sonnet-5`, varying only the request body:
>
> | request | response |
> | --- | --- |
> | `temperature` omitted | **400 `{"detail":"Model not found"}`** |
> | `temperature: 0.2` | 400, and honest about it — "only temperature=1 is supported" |
> | `temperature: 1` | 200 |
>
> So the model name is a red herring: Claude gateway rejects the *request shape* and blames the model. Send
> `temperature: 1` explicitly on this provider. `max_tokens: 4000` is fine either way.
>
> **Worse, the model-level fallback cannot rescue it.** `tagger.ts` falls through to
> `fallbackModel` on a **404** but THROWS on a **400**, so a Claude gateway failure of this shape skips the
> model chain entirely and drops to the next provider. The chain looks configured and is
> unreachable on this path — which is how `check-llm.ts` can report "2/2 via LLM" while none of it
> came from the Claude gateway. If you fix the temperature, also decide whether a 400 should fall through.

> `README.md` predates the current architecture. Trust the code and this file where they disagree.

## Architecture

PulseBLR's purpose is narrow: surface Bengaluru **software and hardware engineering**
events that are worth attending **to make professional connections**, and track who you
met. It's a PWA (service worker + `manifest.json`, share-target support).

The scraper still ingests the whole city (concerts, treks, book clubs and all) because
one broad pass is cheaper than many narrow ones and the classifier sorts it out — but
the **public feed is `techOnly` UNCONDITIONALLY**. Roughly 26% of the corpus is tech;
the other 74% is noise for this product's purpose.

> **THERE IS NO LONGER A "SHOW ALL EVENTS" OPT-OUT, and `?techOnly=false` is not honoured.**
> The filter rail used to carry the toggle. Measured 2026-09-06: 1158 upcoming events, 297 tech —
> so one tap turned a sharp product into a listings site that was 74% concerts and treks. Removed
> 2026-09-06 at the owner's direction, along with the "Everything else" category group (with
> `techOnly` unconditional none of its categories can match, so it could only render empty or show
> a count that clicking would not honour) and `techOnly` from `countActive` (otherwise an
> unfiltered feed reads "1 filter active" beside a Clear button that cannot clear it).
>
> The URL parameter is **stripped on load** rather than merely ignored — obeying it while hiding
> the control would leave the hatch open to any old bookmark, and the URL would then assert
> something the feed does not do and propagate on every copy. Stripped in the read effect, NOT the
> URL writer: that writer's deps are `[query, when, sort, view, filters]`, and hydration changes
> none of them because `techOnly` is pinned true in the initial state — so it runs once before
> hydration, returns early at its guard, and never runs again.
>
> **Nothing was deleted.** The non-tech events are still stored, still scraped and still listed in
> `/admin`, which needs them to correct a mis-tag and because non-tech is where the junk to remove
> lives. `techOnly` remains a real parameter on `/api/events` and in `buildEventFilter` — `/admin`
> uses it. Expressing a UI decision by deleting a query parameter would be the wrong layer.
>
> Consequence to know: `district` (23 upcoming, **0 tech**) and `allevents` (99 upcoming, **5
> tech**) now contribute almost nothing a reader can reach. Disabling them was offered and
> declined — District was added deliberately for city breadth — so they still cost ~130 upstream
> requests a run. Revisit if run time matters.

Two derived fields encode the purpose, and both are recomputable without re-scraping:

- **`isTechEvent`** — software/hardware engineering only. The LLM prompt explicitly
  excludes generic business/sales networking, wellness, book clubs, and paid
  certification sessions that merely name a technology. Sharpening this moved the tech
  count from 239 to 169.

  > **Hardware is a SUPPLY problem, and this is settled — do not re-probe it.** Five
  > independent classes of source were tested and none publishes machine-readable Bengaluru
  > hardware events. Consumer platforms: hardware vocabulary appears in **24 of 1354** events.
  > **IEEE vTools**, the system every IEEE chapter files events in, returns 404/500 — the
  > public surface is retired. **IEEE Bangalore** *has* The Events Calendar installed and its
  > REST route answers (`tribe_events` is a registered post type), but the collection holds
  > **exactly one event, from 2020** — the mechanism exists and is abandoned. **IESA** 404s and
  > **SEMI** 403s. **IISc** has no events post type and its feeds are empty; **IIIT-B** has no
  > `wp-json` at all. A 200 that needs a browser is not a source, and a `tribe_events` route
  > answering 200 means the plugin is installed, not that events exist. Evidence:
  > `probe-hardware-bodies.ts` / `-round2.ts`, `diag-hardware-gap.ts`, `diag-tech-recall.ts`.
  > What *is* actionable is the classifier vocabulary (see §3) — so that when a hardware event
  > does appear, it is not found and then discarded.
- **`connectionScore`** (0-100, `lib/events/connection-score.ts`) — a deterministic
  ranking signal for "will I leave with useful contacts", powering the
  **"Best for connections"** sort. In-person is the biggest term; attendee counts are
  log-scaled; and titles matching certification/cohort/webinar/course are penalised
  hard, because those put you in an audience rather than a room. Measured effect: real
  practitioner meetups with food and a company host score 88-99, while
  "Get Google AI Certified … Cohort" and "Webinar: …" land at 0-2.

  > The funnel list was built around the word **"paid"**, which let the coaching centres
  > through: "Free DevOps Demo Class in Electronic City" scored 58 and "Free Gen AI &
  > Agentic AI Demo at eMexo" scored 70 — both lead generation for paid courses, sitting
  > near the top of the feed. `demo` is now matched under a **lookahead**, because the same
  > word marks the best events and the worst: "Demo Night" and "Demos" are community
  > show-and-tell (and "demo night" already earns the peer bonus), "Demo Day" is
  > networking-dense, while "Demo Class" and "… Demo at \<institute\>" are sales sessions.
  > Course adverts scoring ≥ 50 went 2 → 0. `tests/connection-score.test.ts` pins both the
  > penalised and the spared forms — that lookahead is exactly the kind of thing a later
  > "simplification" breaks silently. Re-run `scripts/backfill-connection-score.ts` after
  > editing the weights, and `scripts/diag-coaching-leak.ts` to re-measure.

### 1. Scraping (`lib/scrapers/`)

**Direct community intake (2026-12-14).** `community-calendars.ts` supplies the admin source filter and
the daily scraper. `npm run scrape -- --only=communities` runs the reviewed chapter directories and
their designated Meetup groups through normal ingestion with pruning disabled. The full run
also includes the citywide Bevy index. Venue and date come from each edition. A chapter name alone
cannot establish location. The public Paytm host profile covers co-hosted events on other calendars.
Ambiguous multi-city dates, venue announcements and placeholder programmes go to the Actions summary
for review. Run-local URL checks reject stale cross-posts pointing to unavailable editions.

**Bevy attendance mode.** On December 14, 133 of 229 in-person records and all 14 hybrids in the GDG
`q=bengaluru` sample had a virtual provider. These numbers include history. Check the edition's
`audience_type` and structured venue. Treating a provider as the attendance mode hid real venues.

```
core/       http (retry + concurrency pool), jsonld, ics, geo, text, types
adapters/   one module per platform, each returns ScrapeResult
pipeline.ts orchestrator: discover → scrape → enrich → tag → ingest → prune
```

**Every adapter is isolated**: it runs in its own try/catch, records its own health, and on failure contributes zero events. One dead feed can never fail a run.

**Coverage compounds through auto-discovery** — this is the central design idea, and it is what covers company events without a hand-maintained list of company websites:

- **Luma**: the public city discover feed (`api.lu.ma/discover/get-paginated-events`) returns fully structured events *and* names each event's host `calendar`. Those calendar ids are harvested and each host's own feed is scraped, which yields far more (recon: *The Product Folks* appeared once in the city feed but had 18 events on its own calendar). Hosts include company calendars like *Razorpay Rize* and *Lyzr Community Events*.
- **Meetup**: city find pages are fanned out across ~72 keywords (pagination is a no-op — pages 1/2/3 return byte-identical payloads, but different keywords return different events). Group slugs are harvested from those pages, then each group's ICS feed is read in one request. The keyword list spans software, **open source** (foss, apache, kafka, cncf, linux, hacktoberfest) and **hardware** (embedded, fpga, vlsi, semiconductor, arduino) topics, because keyword search is the discovery mechanism that works: probing 35 guessed open-source group slugs returned **0 hits**, while keywords both surface events and harvest real slugs.

Discovered sources are **persisted to the `Source` collection** (`kind` + `handle`, unique-sparse index), so every run starts from everything ever found. A first run discovered ~110 Meetup groups and 18 Luma calendars from a seed list of 24.

> **A per-run cap on a compounding set is a permanent blind spot, not a rate limit.** Because
> discovery only ever grows, `maxMeetupGroups`/`maxLumaCalendars` eventually bite — and the
> caps were applied as a bare `.slice()` on an **unsorted** query. Measured 2026-08-23
> (`scripts/diag-source-caps.ts`): **200 Meetup groups known against a cap of 120, so 80 were
> dropped — the same 80 on every run**, since Mongo's return order was stable. No log line, no
> health signal, and in the feed it is indistinguishable from 80 groups with nothing scheduled.
>
> What was in that tail (`scripts/diag-cap-victims.ts`): `microsoft-reactor-bengaluru`
> (6 events), `lfdt-bengaluru` (Linux Foundation, 7), `owasp-bangalore-chapter`,
> `microsoft-365ug`, `makers-tribe` — company events, security and makers, i.e. exactly the
> coverage that was being written off as a supply gap. Worse, **30 groups had never been
> scraped at all and all 30 were past the cap**, so they could never prove themselves.
>
> Two fixes, both needed. `loadDiscovered()` now orders by expected yield — never-scraped
> first (so a new discovery gets its first look), then most productive, then quietest, with the
> long-dead last — so if a cap does bite it drops the least valuable rather than the
> alphabetically unlucky. And `applyCap()` **logs and records a source error** when it bites, so
> the drop can never be silent again. Caps raised to 260 / 120 against 200 / 55 known; a Meetup
> group costs exactly one request (its ICS feed), so the headroom is cheap.
>
> Hand-verified `SEED_MEETUP_GROUPS` are ordered **first**, so a cap can never drop them.

Adapters and their measured quirks — read the file header before changing one, each documents what was tried and rejected:

| Adapter | Mechanism | Notes |
| --- | --- | --- |
| `luma.ts` | Discover + per-host calendar JSON | Best source: cover images, coords, guest counts, ticket prices. Descriptions need enrichment. |
| `meetup.ts` | Keyword fan-out (JSON-LD) + per-group ICS | **ICS emits no `LOCATION`** — venue/image come from `enrichMeetupEvents`. |
| `eventbrite.ts` | Category browse pages (JSON-LD), real pagination | Main source of paid events. The private search API is CSRF-gated (401). |
| `bevy.ts` | `<tenant>/api/search/event` across 5 verified tenants | GDG, CNCF, Snowflake, UiPath, Linux Foundation. Bevy is the ONE route to company-run event pages that returns structured JSON — but `probe-bevy-tenants.ts` found only 5 of 36 candidates are tenants, so guessing `community.<company>.com` does not work. |
| `devevents.ts` | `developers.events/all-events.json` | Curated tech-conference index; the source of the open-source conferences (IndiaFOSS, UbuCon, gRPConf, droidCon, GIDS). `date` is an epoch-millis **array**, and the city is spelled `Bangalore`. |
| `devfolio.ts` | Public hackathons API | Filters out the vendor's own `(Demo)`/`Fake` sandbox rows. |
| `unstop.ts` | Public opportunity search | Listings are **deadlines, not events**; in-person Bengaluru only. |
| `allevents.ts` | City page JSON-LD | Category pages are NOT category-scoped — `/technology` and `/music` return identical sets. Culture/concerts only. |
| `district.ts` | Sitemap → per-event JSON-LD | **The city-breadth source, not a tech one** — comedy, concerts, theatre, cultural festivals, runs, business networking. Measured 0 of 23 flagged `isTechEvent`, which is the safety argument: the feed defaults to `techOnly`, so breadth cannot dilute it. Best field coverage of any source (venue/address/image/description/price/organizer all 100%). **The slug is the filter:** District appends the date for dated events and omits it for its always-on "experiences" catalogue; 11 of 11 dated slugs were real events, 13 of 13 undated ones were Timezone arcades, vineyard tours and play areas reporting `startDate` = today. Undated slugs are skipped WITHOUT a request, so the run costs ~27 fetches rather than 365 × 233 KB. Fails loudly: zero dated slugs is reported as a source error. |
| `universal.ts` | JSON-LD → ICS → RSS → embedded JSON, for any URL | Adding a company page is a one-line registry entry. Deliberately has **no** LLM-on-HTML or selector-guessing fallback. **Measured: 19 of the 20 pages in `COMPANY_EVENT_PAGES` yield nothing** — corporate marketing sites are JS-rendered shells with no schema.org markup. Kept because each costs one request and starts working the moment a site adds markup. |

### 2. Dedup — two keys, two jobs (`lib/models/Event.ts`)

- `dedupHash` — strict, per-source (title + instant + venue + source), unique-indexed. Makes re-scraping idempotent.
- `clusterKey` — fuzzy, cross-source: normalized title + **IST calendar day**. Collapses the same event announced on both Luma and Meetup, while keeping "React Meetup #107" and "#108" distinct (digits are preserved). IST rather than UTC because a 9 PM IST event would otherwise straddle two UTC days.

Ingestion **upserts and merges** rather than skipping duplicates (`mergeInto`): a later sighting may only fill gaps or improve values, never blank them. That is what makes multi-source coverage additive.

> **Consequence to remember:** because merging *unions* categories, a bad tag can never be removed by re-scraping. Fixing tags requires `scripts/retag-events.ts`, which replaces them.

Both keys are derived in a **`pre('validate')`** hook, and that is not interchangeable with `pre('save')`. Mongoose registers its own validation as the first pre-save middleware, so a `pre('save')` hook that fills a `required` field never runs — validation has already rejected the document. Verified with `scripts/diag-hook-order.ts`: identical logic fails in `pre('save')` (hook body never entered) and succeeds in `pre('validate')`. This cost 3 events in one run — six documents predating `clusterKey` were stored without it, and merging a fresh sighting into one threw `clusterKey: Path 'clusterKey' is required`. The hook now self-heals such documents; `scripts/diag-clusterkey-selfheal.ts` asserts it end-to-end.

### 3. LLM tagging (`lib/llm/tagger.ts`)

`tagEvents(inputs)` classifies in **batches of 5** (measured: batch-of-8 with 600-char descriptions caused enough wrong-length responses that only 8 of 840 events got LLM tags). Parsing is deliberately lenient — a short array is applied positionally and the remainder keeps keyword tags, rather than discarding the whole batch. `keywordTagging` is the floor, so an event is never dropped for want of a classification.

The category taxonomy (`EVENT_CATEGORIES`, 32 values) lives in `lib/models/Event.ts` and the system prompt is generated from it, so they cannot drift.

> **The circuit breaker is scoped to the PROCESS, not to one `tagEvents()` call**, and
> that distinction is not academic. It used to be per-call while logging that the
> provider was "disabled for this run" — which happened to be true only for
> `npm run scrape`, because `pipeline.ts` calls `tagEvents()` exactly **once** with the
> whole corpus. Every other caller re-probed a dead provider `TRIP_AFTER` times per
> call: `retag-events.ts` chunks by 40 (25 calls on `--all` over ~1000 events), and the
> Next.js server tags one event per call on the manual add-event path. Two disable
> scopes now match the two kinds of evidence — a **401/403 retires the provider for the
> whole process on the first rejection** (a credential cannot heal without a restart,
> so this is the provider-level analogue of the 404 → `DEAD_MODELS` rule), while
> transient failures trip a 10-minute cooldown so a long-lived server heals instead of
> needing a redeploy. The Anthropic tier needs its own hook because it calls the SDK
> rather than `callOpenAICompatible`; it was the last tier still retrying a rejected
> credential `TRIP_AFTER` times per call. Measured by `scripts/diag-breaker-scope.ts`:
> 5 doomed requests across six calls where the per-call breaker spent 18.

> Keyword regexes are load-bearing when the LLM is unavailable, and loose ones do real damage: a bare `\bpm\b` matched the "PM" in "6 PM" and tagged a fifth of the corpus `Product/Design`. Keep them specific.

> **The discovery keywords and the classifier vocabulary must agree.** The Meetup fan-out
> searches `vlsi`, `fpga`, `semiconductor` and `embedded`, but the keyword floor knew only the
> last two — so a chip-design meetup could be *discovered* and then, with every LLM provider
> down, stored with zero categories and `isTechEvent: false`. Found and then discarded.
> `Hardware/Robotics` now covers what Bengaluru's silicon community actually writes (`vlsi`,
> `verilog`, `vhdl`, `risc-v`, `asic`, `tapeout`, `photonics`, `mems`, `microcontroller`,
> `mechatronics`, `signal processing`, `electron devices`, `3d printing`, `makerspace`,
> `sensors`). Run `scripts/diag-hardware-vocabulary.ts` after touching it — **its negative
> half is the important half**, because a widened regex fails by silently over-matching and
> no aggregate count reveals that.

> **"Tech" is defined TWICE, and the two can disagree.** `isTechEvent` is what `techOnly`
> filters on (`lib/events/query.ts`: `filter.isTechEvent = true`); membership of
> `TECH_CATEGORY_NAMES` is what the "Tech topic" rail counts. The keyword floor derives one
> from the other, so it cannot drift — the LLM sets both independently, so it can. Measured at
> 75 of 1048 upcoming events (7.2%), with `IndiaFOSS 2026` stored `[Arts/Culture, AI/ML,
> Data/Analytics]` and `isTechEvent: false`, i.e. **hidden from the default feed**. Those
> mis-tags carry the signature of the batch-misalignment bug: categories belonging to a
> different event in the same batch of five.
>
> The fix was `retag-events.ts --inconsistent`, not `--all`. A blanket retag is not free —
> measured with `diag-retag-preview.ts`, the current provider fixes flags well (7 fixed, 0
> broken) but returns **fewer** categories, so `Databricks Campus Hackathon` came back
> `[Data/Analytics]` having held `[Hackathon, AI/ML, Data/Analytics]`. Selecting only the
> self-contradicting documents took disagreement to 0.6% while leaving consistent documents
> their richer tags. `diag-flagship-events.ts` then confirms 0 marquee events hidden.

> **That `--inconsistent` choice was a decision about a MODEL, not a law — re-decide it when the
> provider changes.** The measurement above is specific to `llama-3.1-8b`: it fixes `isTechEvent`
> well but returns FEWER categories, losing a correct Event-type tag the filter rail depends on.
> That trade-off is a property of an 8B model. A frontier model on the Claude gateway path may well invert
> it, which would make `--all` strictly better and would reach the *agreed-upon* errors
> `--inconsistent` is structurally blind to (see the next warning).
>
> Re-measure with `diag-retag-preview.ts` before switching — it writes nothing, and its rule is
> that FIXED must clearly exceed BROKE with no control regressing. **Fix the Claude gateway temperature
> defect documented under Environment first**, or the preview silently measures NVIDIA again and
> tells you nothing about the model you are actually asking about.

> **Consistency-based selection is structurally blind to agreed-upon errors, and that blind
> spot has now bitten twice.** `--inconsistent` finds documents whose two "tech" signals
> contradict each other. A board-game night tagged `[Web/Mobile]` with `isTechEvent: true` is
> **self-consistent and wrong**, so it survives — as did the `Gaming/XR` leak. Both were found
> by reading the feed's actual first page. When a wrong tag is *agreed upon*, only content-based
> selection reaches it: `retag-category.ts --match=<title regex>`.
>
> Measured: "Sunday Sports🏏 & Dinner meet🍛" stored `[AI/ML, Data/Analytics]` with a description
> reading "cricket sesh followed by dinner", and "Sunday Jamming 🎶" stored `[Web/Mobile,
> Gaming/XR]`. No technical text in either — those categories belong to other events in the same
> batch of five, and **ingestion unions categories, so re-scraping can never remove them.**

> **A count is not a ranking, and the user sees the ranking.** Tech precision measured 98% while
> the top of the default feed was board games and jamming: the feed sorts soonest-first, so 2% of
> the corpus was 10% of the first twenty. `diag-tech-fp.ts` reports the first-page share
> separately for this reason. Same story for the coaching-centre adverts — `connectionScore`
> buries them correctly, but the default sort is soonest, so the penalty never reached the page.

> **UPDATE to the warning above — the default sort is no longer `soonest`, it is `connections`**
> (`8b0b247`). Read the paragraph above as the history that motivated the change, not as current
> behaviour. The measurement that drove it, first 20 rows of the default tech feed: `soonest` gave
> median score 20 with 15 of 20 ONLINE and 14 of 20 clean; `connections` gives median 88, 0 online,
> 19 of 20 clean. The corpus is near-evenly split (163 in-person / 174 online), so that gap is not
> supply — online events post more often and at shorter notice, so chronological ordering does not
> merely fail to rank, it actively selects the worst quartile. `diag-tech-fp.ts` now reports 0 of
> 20 on the first page.

> **Triage a leak by RANK, not by what was reported.** Because the default sort is `connections`
> and `connectionScore` penalises online hard while rewarding in-person-with-a-venue, a leak is
> never uniform in visibility. Measured 2026-08-24 with `diag-offcity.ts`: of 10 off-city tech
> rows, `KONG API + AI Summit 2026` (Los Angeles) scored a flat 100 and sat at **#2 in the entire
> tech feed**, while the four `Chennai - Build Your First AI Agent` rows that prompted the gate
> scored 15 and sat at **#279–#301**, where nobody scrolls. The rows a user actually meets were
> close to the inverse of the rows that got reported, so a partial cleanup triaged by complaint
> would have fixed the invisible ones and left the prominent one. The general form: **a diagnostic
> that names rows without ranking them under-reports severity.** `diag-offcity.ts` now prints
> `feed#N score S` per row plus a severity block, ranked via `buildSort('connections')` — the
> feed's own sort function, not a copy, for the same reason `CATEGORY_KEYWORDS` is exported.

> **`diag-tech-fp.ts` reporting 0 of 20 on page 1 is CONSISTENT with off-city rows sitting in the
> feed, not in tension with it.** Only 1 of those 10 rows was in the top 20, and a Los Angeles
> developer summit is a *true* positive for "is this tech" — that probe measures topic, not
> geography. The two numbers read as contradictory and are not, which is precisely why geo needed
> its own diagnostic rather than being folded into the tech-precision one.

> **`isTechEvent` excludes course selling EVEN WHEN THE SESSION IS FREE.** The prompt used to say
> "**paid** certification or course-selling sessions", and "paid" was exactly what let "Free
> DevOps Demo Class in Electronic City" and "Java Training with Placement" into the tech feed.
> The identical wording gap existed in `connection-score.ts`'s funnel list, which is why it is
> worth stating rather than patching quietly: the test is **what happens in the room** — a sales
> pitch to an audience is false however technical the syllabus sounds.

> **Internal consistency is not correctness.** A metric that only finds contradictions is
> blind to agreed-upon errors, so read the feed's actual first page, not just its totals.
> `Gaming/XR` — the one entry in `TECH_CATEGORY_NAMES` whose everyday sense is a *leisure*
> activity — had become the bin the classifier reached for when unsure: of 7 upcoming events
> tagged with it, **zero** were games engineering, and it had put a DJ night, a board-game
> Sunday and a design-thinking workshop into the tech feed. Two causes, both fixed: the
> keyword `gaming` matched "Board**Gaming**", and the prompt never said the category means
> games *engineering*. `scripts/retag-category.ts "Gaming/XR"` re-decided all seven.

> **An `Agents` / `GenAI` split is the one competitor-audit recommendation that was not built,
> and it cannot be done cheaply.** The corpus is saturated with agentic-AI events and
> they all collapse into a single `AI/ML` chip, so someone wanting agent engineering and someone
> wanting classical ML get the same filter. The obvious cheap fix — surface the `tags` already
> collected — does not exist to be surfaced: `diag-tag-supply.ts` measured 32 of 1212 upcoming
> events carrying any tag, **8 of 334** tech ones, and six distinct values in the whole corpus.
> Tags would have to be GENERATED by the tagger, competing for the same batch budget as the
> categories that already work. A real feature, not a tidy-up.

> **Never edit `tagger.ts` through a shell heredoc.** Doing so once rewrote all 70 `\b`
> word boundaries as literal **0x08 BACKSPACE bytes**, so `/\b(ai|...)\b/i` became
> `/<BS>(ai|...)<BS>/i` and matched *nothing* — `keywordTagging()` was silently dead
> code. It was invisible because the LLM tier was succeeding on 100% of events, but the
> documented floor ("an event is never dropped for want of a classification") had no
> floor at all: with every provider down, events would store zero categories and no
> `isTechEvent`. Measured before the repair: 0 of 10 representative events classified.
> After: 10 of 10. Use the Write/Edit tools or a Python file for this file, and run
> `scripts/diag-keyword-tagging.ts` afterwards — its decisive assertion is the
> aggregate count, because a mangled boundary yields *no* categories rather than a few
> wrong ones. `python -c "print(open('lib/llm/tagger.ts','rb').read().count(b'\x08'))"`
> must print `0`.

### 4. Company attribution (`lib/companies/`)

The product goal is "every Bengaluru company that runs events is listed". Platform
search cannot deliver that, and recon proved it: on Meetup a **nonsense keyword
returns the same 12 results as "Google"** (12 is the page size, not a match count),
and only 5 of those 12 even mention Google. Eventbrite's company URLs return 0.

The obvious alternative — go straight to the per-event microsites companies build,
like `aws-experience.com` or `aws.amazon.com/events/summits/` — was probed and
**rejected on evidence** (`probe-event-microsites.ts`, `probe-microsites-round2.ts`):
`aws-experience.com` serves a 1.6 KB Angular shell with no data in the HTML, and every
`aws.amazon.com/api/dirs` directory id returns 0 items. Corporate marketing pages are
the same story — 19 of 20 in `COMPANY_EVENT_PAGES` yield nothing. Scraping those would
need a headless browser per site plus per-site selectors, which is exactly the
brittleness `universal.ts` refuses to take on.

What actually reaches company events, in order of yield: company-run **Meetup groups**
(docker-bangalore, bangalore-mongodb-user-group, microsoft-azure-bangalore,
servicenow-bangalore, thoughtworks-bangalore …), company **Luma calendars** (Razorpay
Rize, Lyzr), **Bevy tenants**, and `developers.events` for conferences.

So the question is inverted. Rather than asking each platform "what are Google's
events", we resolve the host strings we ALREADY scrape — 86% of events name their
organiser — into canonical companies:

- `registry.ts` — ~109 companies with a Bengaluru presence, each tagged with a
  `sector` and a **`strength`**.
- `resolve.ts` — matches text to companies and writes `Event.companies[]`.

> **`strength` is the load-bearing field.** A naive substring match is actively
> harmful: measured against the live corpus it reported "Intel" 37 times (matching
> *intel*ligence), "CRED" 31 (*cred*entials, in*cred*ible) and "SAP" 157. So
> `distinctive` names (Razorpay, BrowserStack) may be matched anywhere including
> descriptions, while `ambiguous` ones (Intel, Meta, Target, CRED, SAP, Apple,
> Docker, Redis) are matched **only against the organiser field**, where a bare
> mention really does mean the company is hosting. When in doubt, choose `ambiguous`.

Attribution is derived data — `scripts/backfill-companies.ts` recomputes it from
stored fields after any registry change, with no re-scraping.

> **`Event.companies` is RECOMPUTED at ingest, not unioned — and that had to change.** It used
> to union, on the reasoning that "the resolver only emits names it could actually justify".
> True at the moment of writing; union is forever. Enrichment **replaces** descriptions on most
> runs (Meetup's ICS carries none at all), so a name justified by text that no longer exists
> survives permanently — and tightening a `strength` from `distinctive` to `ambiguous`, the
> documented remedy for a false positive, cannot undo the rows it already produced.
>
> Measured: `Docker` was attributed to *"Meetup new people/seekers of SriVidya Tradition"*,
> hosted by "srividya personal spiritua", with the string `docker` in **no field** of the
> document (`scripts/diag-company-leak.ts`). Exactly the harm `strength` exists to prevent, from
> a direction `strength` cannot defend against.
>
> Recomputing is the right shape because the field is purely derived from the same document and
> `resolveCompanies()` is local and cheap — no network, no LLM. Ingest and
> `backfill-companies.ts` now agree, instead of the backfill existing to clean up after ingest.
> Co-hosts are not lost: the merge has already taken the best organiser, title, venue and tags
> from both sightings, so the resolver sees strictly more evidence than either source alone.
>
> Consequence to expect after running the backfill: **attributions fell 150 → 109 and distinct
> companies 51 → 27.** The higher figures were accumulated history plus names appearing only in
> descriptions, which the resolver deliberately never matches. 109 is what the current text can
> justify.

Company names are also fed into the Meetup keyword fan-out. That is a *discovery*
lever only (it surfaces real events like "Building AI Agents with Microsoft Foundry"
and harvests more group slugs); the irrelevant remainder collapses at ingest.

`/companies` browses every company with events, and deliberately also shows the
companies with **nothing** scheduled and the hosts the registry does **not** yet
recognise — so the coverage gap is visible rather than hidden.

> **IT IS NO LONGER IN THE PUBLIC NAV** (2026-09-06, owner's direction). That coverage-gap view is
> an operator's question, not a reader's: measured, 44 of 375 companies have any events, so a
> visitor met a mostly-empty directory with no way to tell that was deliberate. The entry point is
> now a link in `/admin`'s header.
>
> **The ROUTE stays public and unguarded, and that is not an oversight.** `app/events/[id]` links to
> `/companies?q=<name>` from every event naming a company; gating the page would turn that into a
> sign-in wall for a reader following a link about the event in front of them. What was removed is a
> top-level destination, not a capability — so do not "finish the job" by adding it to
> `PROTECTED_PATHS`.

### 5. Query layer (`lib/events/query.ts`)

Shared by `/api/events` and `/api/events/facets` so the list and the counts beside the filters can never disagree. Time windows (`when=today|tomorrow|weekend|week|month`) resolve in **IST**. Search uses `$text` for multi-word queries (weighted relevance) and a substring regex for single words, because `$text` only matches whole words and a search box must work mid-typing — **both paths search `description`**.

"Upcoming" includes in-progress events, but an event only counts as ongoing if it *also started recently*; without that floor an Eventbrite evergreen listing dated 2015→2030 sat at the top of the feed permanently. `pipeline.ts` rejects such listings at the source.

### 6. Auth & per-user scoping

NextAuth v5 (Auth.js) config lives in the root `auth.ts`, imported as `@/auth`. Strategy is **JWT** (no DB session): the `jwt` callback stashes the Google `sub`/email/name/picture into the token *and* upserts the `User` doc by `googleId` on first sign-in; `session` surfaces `token.sub` as `session.user.id`. Server code uses `getCurrentUserId()` (`lib/auth-helpers.ts`). `proxy.ts` redirects `/dashboard`, `/tracker`, `/add-event` and `/settings` to `/login`. **Everything user-owned must be scoped by `userId`** — `TrackerEntry` has a compound-unique index `{ userId, eventId }`.

> **`proxy.ts` NO LONGER GATES PAGES, AND EVERY PROXY NOTE BELOW IS NOW HISTORY.** Read the two
> warnings that follow as the record of why this layer was removed, not as current behaviour.
>
> The check looked for an Auth.js session cookie BY NAME in the edge runtime. Two independent
> problems, neither fixable there:
>
> · **It secured nothing.** The edge has no secret to verify a JWT with, so it could only ask "is a
>   cookie present". Measured against production: `Cookie: __Secure-authjs.session-token=dummy`
>   returned **200** on all eight protected paths. A stranger walked past it by inventing a cookie.
>   Putting the secret in the edge to make it real is the wrong trade too - getting that wrong
>   signs out every user at once.
> · **It locked out users who were signed in.** Confirmed from the app's own screen, which is the
>   only reason this was finally provable: `/login?callbackUrl=%2Ffolders` rendered "You're already
>   signed in as <the address>". So the browser held a session `/api/auth/session` could decode
>   while the proxy had just refused the navigation that led there. Only `proxy.ts` writes that URL
>   shape, so the redirect was unambiguously from there.
>
> A check that cannot refuse an attacker but does refuse a real user has negative value. **Two
> earlier attempts to fix this by tuning the cookie matching (chunked-cookie support, then
> forwarding `callbackUrl`) were both real defects and neither was this bug** - which is the lesson
> worth keeping: the instrument was wrong, not its calibration.
>
> **Where the gate lives now.** Authorisation is unchanged: `requireUser()` / `requireAdmin()` on
> every private API route, and `/admin`'s own server-component session + allowlist check, which
> still `redirect()`s and is still asserted by `diag-api-auth.ts`. What to DRAW is
> `app/components/ProtectedRouteGate.tsx`, mounted inside `Providers` in the root layout, which
> asks `useSession()` - the same session the API routes see - so the page and its data cannot
> disagree. `lib/protected-routes.ts` holds the path list, and `tests/protected-routes.test.ts`
> pins the prefix-matching trap that `/c/<token>` and `/f/<token>` depend on.
>
> **`loading` renders the page, deliberately.** `useSession()` starts as `loading` on every hard
> navigation, and treating that as signed-out would flash a sign-in wall at a signed-in user - the
> same false-negative class, moved to the client. Only a settled `unauthenticated` gates, so the
> gate fails OPEN.
>
> **Consequence for `diag-api-auth.ts`: a 200 on those seven pages is now CORRECT.** They are all
> client components, so no user data is in the HTML; the script asserts that separately by scanning
> the anonymous response for an email address. Its canary needs an ALPHABETIC TLD - a looser
> pattern matched `FILL@100..700` from the Material Symbols URL in `app/layout.tsx` and reported
> all seven as leaking, and a canary that cries wolf everywhere gets switched off.

> **`/dashboard` HAD ITS OWN NAV AND ITS OWN HERO, WHICH IS WHY IT LOOKED LIKE A DIFFERENT APP.**
> It hand-rolled a desktop nav, a mobile header and a bottom bar from a local `NAV_LINKS` array,
> and that array had gone **stale**: it offered Feed / Calendar / Tracker / Add / Settings and was
> missing Companies, People and Dashboard itself. So opening the dashboard changed the whole chrome
> AND dropped links the rest of the app has. It also drew a full-bleed **black** hero, the loudest
> element in the product, on exactly one page - against the globals.css rule that keeps everything
> greyscale so cover images are the only colour. Now uses the shared `DesktopNav` /
> `MobileBottomNav`. A second copy of the nav cannot stay in step with the first; do not reintroduce
> one.

> **THE LOGIN PAGE THREW AWAY THE `callbackUrl`, WHICH IS WHY SIGNING IN LOOKED LIKE IT FAILED.**
> `proxy.ts` carefully appends `?callbackUrl=<path>` when it bounces a signed-out visitor, and
> `app/login/page.tsx` passed a hard-coded `signIn('google', { callbackUrl: '/' })`. So the
> sequence was: tap **Tracker**, get sent to `/login`, sign in with Google, and land on the **home
> page**. Nothing tells the user the sign-in worked, and the page they asked for never opens - which
> is indistinguishable from being refused, and is exactly how it was reported ("clicking on the
> tracker and people it redirects to sign in").
>
> **Forwarding the parameter is not the whole fix, because the value is attacker-chosen.** Passing
> it through raw is a textbook open redirect: `…/login?callbackUrl=https://evil.example/login` gives
> a real sign-in on the real domain that lands on somebody else's page - better phishing than a
> lookalike domain, because every signal up to the final hop is genuine. `lib/auth-callback-url.ts`
> allows exactly one shape, a same-origin absolute path, and `tests/auth-callback-url.test.ts` pins
> the rejections that a `startsWith('/')` check would wave through: `//evil.example` and
> `/\evil.example` (browsers read both as a HOST), their percent-encoded forms - which is why
> decoding happens BEFORE inspection - and control characters, since browsers strip tab/CR/LF while
> parsing a URL so `/<TAB>/evil.example` would BECOME protocol-relative.
>
> It also refuses `/login` itself. Otherwise the proxy sends you to `/login`, `/login` sends you to
> `/login`, forever.
>
> **The second half: `/login` now says when you are ALREADY signed in.** Reaching it with a live
> session is not hypothetical - the proxy decides on the session COOKIE while the page reads the
> session through `/api/auth/session`, and when those disagree the user is shown a "Sign in" button
> while holding a perfectly good session. It now names the account and offers **Continue**.
> Deliberately a BUTTON, not an auto-redirect: if the proxy is going to bounce that navigation
> again, redirecting automatically turns one confusing screen into an infinite loop, which is
> strictly worse. Verified end to end against the production build - `callbackUrl=%2Ftracker`
> reaches Auth.js as `/tracker` where it used to be `/`, and `%2F%2Fevil.example%2Fsteal` is
> coerced to `/`.

> **`proxy.ts` WAS BLIND TO A CHUNKED SESSION COOKIE, and that failure mode is a total sign-out
> that looks like the app forgetting you.** It compared the cookie name against two exact strings.
> `@auth/core/lib/utils/cookie.js` splits the session cookie once the value passes
> `ALLOWED_COOKIE_SIZE - ESTIMATED_EMPTY_COOKIE_SIZE` (4096 - 160 = **3936** chars) into
> `<name>.0`, `<name>.1`, ... and **the unchunked name then does not exist at all** - so a perfectly
> valid session read as "signed out" on `/tracker`, `/folders`, `/add-event`, `/settings`, `/admin`,
> `/scan` and `/card` simultaneously, while the client still drew the avatar because
> `/api/auth/session` reassembles the chunks and this did not. Measured against production:
>
> | `Cookie:` sent to `/tracker` | response |
> | --- | --- |
> | *(none)* | 307 to `/login?callbackUrl=%2Ftracker` |
> | `__Secure-authjs.session-token=x` | **200** |
> | `__Secure-authjs.session-token.0=x` | **307 to `/login`** |
>
> **It is latent, not currently firing.** A real Google session encoded with this app's own
> `encode()` measured **649-883 chars** against the 3936 threshold, so nothing chunks today. It goes
> live the moment a token grows - a longer `picture` URL, a longer display name, one more claim in
> the `jwt` callback. `tests/proxy-session-cookie.test.ts` pins it (23 cases), including that
> `__Host-authjs.csrf-token`, `__Secure-authjs.callback-url` and the PKCE verifier must NOT count as
> a session (all three are set on any anonymous visit to `/api/auth/csrf`, so accepting one would
> admit every visitor), and that `/c/<token>` and `/f/<token>` stay public.
>
> **The check stays a PRESENCE check, deliberately.** Verifying the JWT in the proxy needs the
> secret in the edge runtime, and getting that wrong logs out every user at once - the blast radius
> is the whole app, not one route. The boundary is `requireUser()` in each handler. So this layer may
> only ever become MORE permissive.

> **`GET /api/me/whoami` exists to tell "looks signed in" apart from "is signed in", because the app
> can be both at once.** `NavBar` draws the avatar when `session.user` is merely TRUTHY, while
> `getCurrentUserId()` returns `session?.user?.id ?? null` and every `requireUser()` route answers
> 401 on null. **A session missing `user.id` therefore looks signed in and behaves signed out** -
> the avatar renders, and `/tracker` loads its shell and then shows its own "Sign in to use your
> tracker" panel, whose button links to `/login`. That is indistinguishable from a redirect to
> anyone reporting it, and it is why a report of "it sends me to the login page" must not be assumed
> to be `proxy.ts`.
>
> The route is deliberately **not** behind a guard - it has to work exactly when the session is
> broken, which is when a guard would refuse it. Safe because every field derives from the caller's
> own cookies: it returns cookie **names**, never values, and truncates the user id, so an anonymous
> request gets all-false and learns nothing. `sentSessionCookie` vs `hasUserId` is the whole
> diagnostic - cookie absent is a cookie/domain/expiry problem, cookie present with no user id is a
> token-shape problem, and the two have nothing in common.

> **NOTHING EXERCISES THE GOOGLE JWT PATH.** Every `scripts/diag-*.ts` that signs in uses the
> DEV_LOGIN provider, and `auth.ts`'s dev-login branch sets `token.sub` **explicitly** while the
> Google branch relies on `profile.sub ?? token.sub`. So the one field every `requireUser()` route
> depends on is set by hand in every test and inferred in production. `next start` cannot close this
> gap either - `lib/dev-login.ts` requires `NODE_ENV !== 'production'`, so the provider is correctly
> unavailable in exactly the build that behaves like production. Treat a production-only auth report
> as plausible even when the whole diag suite is green.

> **`proxy.ts` protects NO API route.** Its matcher is `'/((?!api|_next/static|…).*)'` — `api` is the first negative-lookahead term, so the proxy never runs for `/api/*`. Every API guard must live in its own handler. Six endpoints were reachable with no credentials because of this (`POST /api/events`, `PUT`+`DELETE /api/events/[id]`, `POST /api/sources`, `PUT`+`DELETE /api/sources/[id]`, `POST /api/scrape`, `POST /api/scrape-url`, `POST`+`GET /api/notifications/send-digest`). `scripts/diag-api-auth.ts` hits every one signed-out and asserts a refusal; run it after touching any route.

> **A route that hands the raw body to Mongoose reports the CALLER's mistake as a 500, and
> pays for it twice.** Both tracker write paths did — `POST /api/tracker` via
> `TrackerEntry.create({ ...body, userId })`, `PUT /api/tracker/[id]` via `{ $set: body }` with
> `runValidators: true`. Either way a bad `status` raised a Mongoose ValidationError, which
> reached the catch-all and was returned as **500 with `details: err.message`**:
>
> ```
> TrackerEntry validation failed: status: `Ghosted` is not a valid enum value for path `status`.
> ```
>
> Two defects in one response. A 5xx tells a client "server fault, retry" when retrying can
> never work, and it hides a real fault behind the same code as a typo. And the body hands
> back the model name and the schema path — free reconnaissance on the internal shape of the
> data. The same four field classes all did it: the `status` enum, `appliedAt`'s date cast,
> `connections[].name`'s `required`, and a malformed `eventId` reaching `Event.findById()` as
> a CastError. A malformed JSON body did it one layer earlier, since `request.json()` throws.
>
> `lib/tracker/validate.ts` now runs **before** the write and before `connectDB()` — a bad
> request needs no database to refuse. It is pure, so `tests/tracker-validation.test.ts` pins
> it without a server, and `TRACKER_STATUSES` lives there for the schema enum to import, so
> the list the API rejects against cannot drift from the list the schema enforces (the same
> arrangement as `EVENT_CATEGORIES` in `lib/event-types.ts`).
>
> Two things to preserve if you touch it. **Do not make the validator stricter than the
> schema where a client depends on the leniency:** a Date path casts `''` to null and
> `EditTrackerModal`'s `EMPTY` draft sends `followUpAt: ''` for anyone recorded without a
> follow-up date, so refusing `''` would 400 every save from the one screen that records
> people. And the 500 branch **no longer carries `details`** — the only thing it ever held was
> the message this fix exists to stop leaking, nothing read it, and the real wording is in the
> server log. `isSchemaRejection()` catches a ValidationError that somehow still gets through
> and answers 400 rather than letting it revert to a 500.
>
> **The same `details: err.message` shape is still on ~10 other routes** — `POST /api/events`
> (whose `category` enum is the identical defect), `/api/contacts`, `/api/contacts/sync`,
> `/api/folders`, `/api/me/card` and others. Not fixed here; the pattern to copy is above.
>
> **UPDATE 2026-09-30 — CLOSED, and the list above had gone stale before it was.** Measured on
> `feat/mobile-app`: every route it names already omitted `details`; the one remaining body leak was
> `scrape-url`. The real residue was wrong status codes, 11000s handled without `keyPattern`, and raw
> Mongoose errors in `console.error` (their messages carry the caller's values). All of it now goes
> through `lib/http/errors.ts` (`rejectedFields`, `routeFailure`, `duplicateKeyFields`,
> `errorLogLine`), which re-exports this section's `isSchemaRejection` so there is still one
> definition. `tests/api-error-leaks.test.ts` is a TypeScript-AST scanner over 66 route and handler
> files that fails on any `.message`/`.stack`/`keyValue`/`details` or caught-error value reaching a
> response body. It also found a leak this list never named: `GET /api/notifications/send-digest`
> gave ANY signed-in user every failing source's URL and raw `lastError`; sources are now admin-only.

**Two guard tiers** live in `lib/api-auth.ts`:

- `requireUser()` — any signed-in user. For per-user data (`/api/tracker`, `/api/phase6`, the digest preview, `/api/scrape-url`).
- `requireAdmin()` — email must be in the `ADMIN_EMAILS` allowlist. For anything **global**: creating/editing/deleting events, adding/removing sources, triggering a scrape, sending the digest email. Google sign-in is open to anyone with a Google account, so "signed in" is not a bar for operations that affect everyone — a stranger could otherwise empty the corpus or loop `/api/scrape` and burn the LLM quota.

`requireAdmin()` **fails closed**: with `ADMIN_EMAILS` unset every admin route returns 503, never "any signed-in user". Neither cron needs it — `daily-scrape.yml` and `daily-digest.yml` run `npm run scrape` / `npm run send-digest` directly rather than calling the API, so there is no shared secret to leak.

> **GUARD FIRST, VALIDATE SECOND — in that order, in every route.** The guard must return
> 401/403 before any body parsing or validation runs. Get it backwards and an anonymous caller
> sending a bad payload receives **400 instead of 401**, which tells a stranger their body parsed
> and validated far enough to be judged — free information about the shape of your API, handed to
> someone with no credentials. It also breaks the contract `scripts/diag-api-auth.ts` asserts,
> which is that *every* mutating route refuses an un-authed request with a refusal code.
>
> This is easy to get wrong precisely when you are doing the right thing. Adding input validation
> to a route is an improvement, and the natural place to put it is at the top of the handler —
> which is above the guard. The tracker write paths were the first routes here to gain a real
> validator, and the ordering is why `diag-api-auth.ts` now probes them with a **deliberately
> invalid body**: a 400 on those two cases means validation outran the guard, and the assertions
> say so in their own labels. Copy that pattern when you add a validator to any of the ~10 routes
> still returning `details: err.message`.

`POST /api/scrape-url` fetches a URL the caller supplies, which made it an SSRF. It now goes through `lib/security/safe-fetch.ts`: http(s) only, no embedded credentials, and every **resolved** address checked against loopback/private/link-local/CGNAT/multicast ranges (including v4-mapped IPv6 and decimal-encoded forms), with redirects followed manually so each hop is re-validated. `scripts/diag-ssrf-guard.ts` asserts the bypasses. Full DNS-rebinding protection would need connection pinning and is documented as out of scope in the module header.

The digest is scoped too: `generateDailyDigest(userId)` takes a **required** userId, because both its `TrackerEntry` queries previously ran unfiltered and `GET /api/notifications/send-digest` served that object anonymously — every user's contacts, companies, follow-up dates and private notes.

### 7. App layer

- `lib/format.ts` — all date/label formatting, **pinned to Asia/Kolkata**. Never format event times with the ambient locale; a server in UTC would put a 9 PM IST event on the wrong day.
- `lib/event-types.ts` — the client-side event shape (dates are ISO **strings** over JSON, not `Date`).
- Feed (`app/page.tsx`) is a date-grouped **time rail** with a "Happening now" bucket pinned above the day groups, plus a grid view, faceted filters with live counts, debounced search, and infinite scroll.
- Event covers use a plain `<img>`, not `next/image`, on purpose: covers come from a long and growing list of third-party CDNs, and `remotePatterns` would break every time a source changes host. The fallback is a category-tinted monogram.

#### Design system (`app/globals.css`)

Four rules carry the whole look. Breaking any one of them is what made the earlier version read as generic:

1. **Tracking is a function of size.** `.t-display` is set at `-0.035em`, `.t-body` at `-0.008em`, `.t-label` at **+0.055em**. A single `letter-spacing` applied across a ramp is the tell of a default type scale. Display sizes use **Inter Tight** (`--font-display`), body uses Inter; headings pick up the display face automatically via an `h1, h2, h3` rule.
2. **Elevation is a ring plus a lift, never one blur.** `--lift-1`/`--lift-2` stack a `0.5px` hairline ring for the edge with a soft offset shadow for the height. The old single `0 4px 40px rgba(0,0,0,.04)` read as fog — no defined edge, barely separated from the page.
3. **Hairlines are alpha, not solid grey.** A solid `#E5E5EA` border looks like a light line on white and a *darker* line on the page grey. `--hairline: rgba(0,0,0,0.07)` composites correctly on both.
4. **One accent, rationed.** `--blue` means "you can act on this" — links, focus, primary actions, the connection meter — and is never decoration. `--live` marks exactly one state. Everything else is greyscale, which is what leaves the **cover images** as the only colourful thing on screen. Eight category gradients, a hero gradient and a `hover-lift` (all verified unreferenced) were deleted for this reason.

Interactive surfaces **press** (`.pressable`, `scale(0.978)`) rather than lift: a hover-grow has no touch equivalent, and most of this app is used on a phone. All motion uses one curve, `--ease: cubic-bezier(0.32, 0.72, 0, 1)` — Apple's decelerate, which settles instead of coasting.

> **SUPERSEDED 2026-09-12 — `.meter` NOW RENDERS NOWHERE. Read the paragraph below as the reasoning
> that justified removing it, not as current behaviour.** The UI direction is explicit: *"Never
> render `connectionScore` as a number, bar, meter, star rating, or percentage. It may only express
> itself as row order, plus at most one factual clause derived from the event's own fields."* The
> argument below — that three bars are honest where "83" is not — is right as far as it goes, and
> the direction takes it one step further: **three bars assert three distinguishable levels**, which
> is the same claim to resolution drawn instead of written. `ConnectionMeter` and `cardReasonLine`
> are deleted; `.meter` survives in `globals.css` with no consumer. What persuades a reader now is
> `score-reason.ts`'s measured clauses, which come from calling the real scorer and differencing —
> and ROW ORDER, which is what the ranking was always for.
>
> **The signature element is the connection meter** (`.meter` + `ConnectionMeter` in `EventRow.tsx`). `connectionScore` is computed for every event and powers the "Best for connections" sort, but it was rendered **nowhere**, so the app's one signal that Luma and Meetup cannot show was invisible and that sort looked arbitrary. It renders as three bars, not the number, because the score is a ranking signal rather than a measurement and printing "83" implies a precision it does not have.

> **Verifying layout changes:** run the clip-aware overlap probe and **exclude `position: fixed`/`sticky` ancestors**. A naive probe reports the command bar and bottom nav "overlapping" every row they scroll over, which is intended behaviour — those bars are near-opaque. Measured after this redesign: 0 content-only overlaps at 1440×900 and 390×844, at both scroll-top and scrolled.
- Calendar (`app/calendar/page.tsx` + `GET /api/events/calendar`) is a month grid of per-day
  volume with a day panel beside it. **It is two endpoints answering one question**, which is the
  arrangement §5 exists to police, so the notes below are all about keeping them from diverging.

  > **A DAY IS A `YYYY-MM-DD` IST KEY HERE, NEVER A `Date`.** The grid was built with date-fns
  > (`startOfMonth`, `eachDayOfInterval`, `getDay`, `format(day, 'd')`), all of which read the
  > BROWSER's clock, while the dots come from `$dateToString ... timezone: IST`. Two calendars for
  > one grid, agreeing only when the browser happens to be in IST. From +13, local midnight on 1
  > September is 31 August 16:30 IST, so the square drawn "1" fetched 31 August; from UTC the day
  > panel's `setHours(0,0,0,0)` fetched 00:00Z-23:59Z, i.e. IST 05:30 today through 05:29 tomorrow -
  > a half-day-shifted list under a heading naming the right day. The month is `YYYY-MM`, the day is
  > `dayKeyIST(...)`, and the calendar arithmetic runs through `Date.UTC` where it is pure calendar
  > maths with no zone in it. Do not reintroduce a `Date` as a day identity.

  > **THE VISIBLE MONTH IS DERIVED FROM THE SELECTED DAY - one piece of state, not two.** They were
  > independent (`currentDate`, `selectedDate`) and disagreed immediately: paging September to
  > October left the panel headed "7 September", describing a day with no square on screen, and no
  > square in October highlighted at all. Paging now lands on today when the target is the current
  > month and the 1st otherwise, so a highlighted square and the panel heading always name the same
  > visible day. `pageMonth` uses the **updater form** of `setState` for a measured reason: reading
  > `monthKey` out of the render that drew the button let React batching collapse four clicks in one
  > tick into a single month, which is invisible until somebody double-taps the chevron.

  > **`MAX_SPAN_DAYS` IS `SPAN_FLOOR_DAYS + 1`, AND THE `+ 1` IS MEASURED, NOT A FUDGE.** The route
  > expands a multi-day event onto every IST day it covers - without that, GIDS and IndiaFOSS drew a
  > dot on day 1 and vanished, on a calendar of all surfaces. The day panel reaches the same events
  > through `spanning`, whose bound is a **lookback**: an event starting on S is admitted to days S
  > through S + `SPAN_FLOOR_DAYS`, fifteen inclusive, not fourteen. Capping the expansion at fourteen
  > made the two sides differ by exactly one day. Measured over September 2026 on the live corpus: 29
  > days agreed and 20 September did not, dot 4 against panel 5, and ONE event was responsible -
  > `AI Agents Workshop`, dated 2026-09-06 to 2026-10-06, a 31-day range that only the cap keeps off
  > the whole grid. **97% agreement reads as noise rather than as an off-by-one**, which is why this
  > is `diag-calendar-consistency.ts` and not a calculation. Now 0 mismatches across four months
  > (Aug/Sep/Oct/Nov 2026, 122 day-comparisons).

  > **`spanning` MADE THE PANEL COMPLETE AND, ON ITS OWN, MISLEADING.** A carried-over event still
  > sorts by its true start, so on 7 September `QUESSATHON` (starting 1 September) was the top row
  > labelled **19:00** - a prominent claim to an evening slot it does not have. The rail now prints
  > `1 Sept onward` instead of a time whenever the start day is not the day being shown. Ranking is
  > deliberately unchanged: things already running belong at the top.

  > **The header's event count is a separate `countDocuments`, NOT the sum of the day buckets.** Once
  > one event occupies several days, summing them double-counts: September reports 312 distinct
  > events across 353 occupied day-slots. Also `techOnly=true` on both fetches - the route advertised
  > and implemented the parameter and the page never sent it, so a tech-only product's calendar
  > counted the whole city (1069 against 312 for September). And the counts route reads
  > `getCurrentUserId()` **nullably**, like `/api/events/facets`: the page is public, and a per-day
  > count IS disclosure at that granularity, so hand-rolling the `$match` had been leaking how many
  > private and pending events sat on each date. Verified with a write-then-delete fixture - two
  > hidden rows on an otherwise empty day left the anonymous dot at 0, with a control confirming they
  > really were in the collection.

  > **Failures are SHOWN.** Both fetches used to `console.error` and fall through to empty state, so
  > a 500 from the counts route rendered "No events this month" - a confident factual claim about
  > Bengaluru standing in for a broken request, the most alarming failure reading as the most
  > reassuring answer. Each half now has its own message and its own retry, and the grid renders
  > dotless rather than claiming zero.

- Tracker (`app/tracker/page.tsx`) is a drag-and-drop kanban with optimistic updates and rollback, a list view, and a "follow-ups due" strip on top.

**Two audiences, two surfaces.** A regular user browses, tracks and applies; they never see the scraping machinery. `/admin` (`app/admin/`) is the operator console: corpus stats, the scraper trigger, source enable/disable/delete, and event administration (delete, and correct a mis-tagged `isTechEvent`). Its data comes from `GET /api/admin/stats` in one round trip, so the dashboard cannot render internally inconsistent totals.

The scraper and source controls used to live in `/settings`, which every signed-in user can open — that was the boundary problem in one page. `/settings` is now purely per-user (account, digest, a "your permissions" list that names what is admin-only) and links to `/admin` only for admins.

> **The home page Spotlight has TWO modes, and the fallback is the point.** `Event.spotlightAt`
> is a date an admin sets from the star toggle in `/admin`'s events panel. With any upcoming event
> pinned, the Spotlight is editorial and the caption reads "Hand-picked"; with none pinned — the
> normal state — it falls back to the top of the same `connectionScore` ranking the feed below uses
> and reads "Best for connections right now". Falling back rather than hiding is deliberate: an
> empty pin set is not a misconfiguration, so the feature has to look finished on a database where
> nobody has ever opened `/admin`.
>
> Four things that are easy to get wrong here:
>
> · **`spotlightAt` is EDITORIAL, not derived.** `connectionScore`, `companies` and `isTechEvent`
>   are all recomputable, so backfills rewrite them freely. A human chose this one, so nothing may
>   recompute or clear it. `mergeInto()` is already safe because it uses an explicit allowlist of
>   SCRAPED fields — keep it that way.
> · **The filter is `{ $type: 'date' }`, not `$exists`.** Unpinning sends `spotlightAt: null`,
>   because `PUT /api/events/[id]` does a plain `$set` and cannot express `$unset`. Under `$exists`
>   that null would read as "pinned". Verified both directions.
> · **It is a query FILTER (`?spotlight=true`), not a separate endpoint**, so a pin is narrowed by
>   the same `techOnly` and upcoming-window logic as everything else — an event pinned in August
>   cannot resurface in October. A bespoke endpoint would be a second definition of "upcoming".
> · **Only two render** (`SPOTLIGHT_COUNT`), most recently pinned first. Pinning a third is allowed
>   and simply does not show, which is worth knowing before wondering why nothing changed.
>
> Adding this field hit the warning at the top of this file — a field on an EXISTING model, where a
> dev server holding a stale schema silently drops the write. Verified from a fresh `tsx` process
> instead: the write persisted, `spotlight=true` matched it, an explicit null stopped matching, and
> `0` of ~1500 documents carry the key when nothing is pinned.

> **"Curated by us" is a SECOND curation surface, and it is not the Spotlight.** A pin promotes
> something the scraper already found; this shelf shows supply the scraper never had —
> `source: 'manual'`, which is what `POST /api/events` writes when a body names no source, i.e.
> every event added by hand through `/add-event`. Those are the events platform coverage misses: an
> invite-only company evening, a college fest, anything announced only in a WhatsApp group.
>
> **The measurement that justifies the section rather than just a badge.** With 5 hand-added
> upcoming events in the corpus, the ranked first page rendered 28 rows and **not one of the 5 was
> among them** — they do not score highly enough on `connectionScore` to reach page 1, so before
> this they were reachable only by paging or by `?source=manual` in the URL. A badge alone would
> have marked them without making them findable.
>
> Four things worth knowing:
>
> · **It sorts `soonest`, NOT `connections` — a deliberate exception to this app's own thesis.**
>   Everywhere else the ranking is the product. Here a human already made the quality judgement by
>   typing the event in, so re-ranking the shelf by `connectionScore` would second-guess the
>   curation with a heuristic and could bury the event the admin most wanted seen. What a reader
>   still needs is WHEN, so the shelf is chronological.
> · **Precedence is enforced by SUBTRACTION at each step: live > spotlight > curated > coming up.**
>   The sets are NOT disjoint — a hand-added event can be in progress, an admin can pin one, and it
>   can rank onto page 1 on merit, so the same `_id` legitimately arrives from three requests.
>   Whichever section claims it first wins.
> · **`CURATED_COUNT` is capped at 6** so a burst of manual adds cannot push the ranked feed off
>   the screen. It still goes through `buildParams`, so a hand-added event must be upcoming and
>   still respects `techOnly` — being typed in by an admin does not exempt a row from the visible
>   filters. All 5 current rows happen to be `isTechEvent: true`, so the default feed shows them;
>   a manually-added NON-tech event would correctly be invisible until "show all events" is on.
> · **The mobile treatment is a horizontal shelf, and the first attempt got it wrong.** Five
>   vertical rows measured 877px and pushed the first ranked row to **y=1899 on 375x812 — 2.34
>   screens of scroll before the feed**, worse than the y=1511 the note above already calls out as
>   too far. A horizontal snap scroller costs one card height instead of five: section 877 -> 412px,
>   feed start 1899 -> **1435px**. Note this is the OPPOSITE width-switch from the Spotlight (which
>   is a grid on desktop and a rail on mobile) for the same reason — two covers fit side by side,
>   six do not stack.
>
> **A shorter list was NOT an option, and this is the trap.** The memo REMOVES these events from
> "Coming up" so nothing renders twice, so a row dropped on mobile is gone from the phone entirely
> rather than merely deferred — the same mistake the Spotlight comment warns about. Every card in
> the scroller stays reachable by swipe or by Tab.

> **When verifying a rebuild in a browser that has this PWA installed, clear the service worker
> first — a stale build looks exactly like your change not working.** Verifying this shelf,
> `next start` rendered markup with no shelf in it while the production build on disk demonstrably
> contained it (`grep -rl overscroll-x-contain .next/static` matched, and the source line was
> there). Unregistering the SW and emptying Cache Storage fixed it:
> ```js
> (await navigator.serviceWorker.getRegistrations()).forEach(r => r.unregister());
> (await caches.keys()).forEach(k => caches.delete(k));  // held pulseblr-static-v3 + -dynamic-v3
> ```
> **The exact mechanism was NOT established, and the obvious explanation is ruled out by the code.**
> `sw.js:78` is `if (url.pathname.startsWith('/_next/')) return;` — the worker never touches Next
> build assets at all — and `sw.js:97` makes navigations **network-first**, with cache used only as
> an offline fallback. So the chunks cannot have come from Cache Storage, and the document is only
> served from cache when the network fetch **fails**. The most likely reading is that the navigation
> landed inside the `next start` stop/restart window, failed, and took the `sw.js:107` offline
> fallback to the previous HTML. The fix is also confounded: the reload that worked used a new query
> string, so it busted the browser's own HTTP cache at the same time.
>
> **So do NOT conclude that deploys fail to reach users.** An earlier draft of this note claimed the
> `v3` cache name pins returning visitors to the previous build until the version is bumped. That is
> wrong for this worker, for the two reasons above — and `sw.js:5` records that serving navigations
> cache-first was the **v1** bug, already fixed. A version bump is not required for a release to
> reach existing installs.

> **`npm run build` does NOT disturb a running `next dev` on Next 16.3.2 — the earlier note in this
> file was over-broad.** Dev artifacts live under `.next/dev/` (observable: `.next/dev/static/
> chunks/`, `.next/dev/server/`), while a production build writes `.next/BUILD_ID`, `.next/static/`
> and `.next/server/`. Verified directly: built while another session held port 3000 and that
> server still answered 200 immediately afterwards. What a build DOES clobber is what a
> **`next start`** server is serving — which is what the phantom-404 incident behind
> `diag-api-auth.ts` actually was. So `pulseblr-verify` on 3100 is safe to use alongside another
> chat's dev server; just rebuild before starting it, not while it runs.

> **`/admin` is a server component and that is load-bearing.** `proxy.ts` can only see whether a session cookie exists; it cannot know whether that session is an admin. So the page re-checks the allowlist server-side and `redirect()`s a non-admin to `/` before any admin markup is generated. `session.user.isAdmin` (set in `auth.ts`) exists **only** to decide whether to draw the nav link — it is a courtesy, not authorisation, and editing it in devtools buys a 403 from `requireAdmin()`. `token.isAdmin` is recomputed on every JWT callback rather than written once at sign-in, so removing someone from `ADMIN_EMAILS` takes effect on their next request instead of whenever their weeks-long token happens to expire.

`scripts/diag-admin-stats.ts` asserts the invariants the dashboard's UI assumes (bucket sums, `tech <= upcoming`, non-empty breakdowns) because the HTTP path cannot be exercised headlessly — Google OAuth can't complete.

### 8. Career intelligence (`lib/helpers/phase6.ts`)

Pending follow-ups, repeat-connection detection (same person across 2+ events),
target-company/recruiter detection, and `getStats(userId)`. Surfaced via `app/api/phase6/*`.

**Person identity now comes from `Contact.contactKey`, and that fixed two real defects.**
`detectRepeatConnections()` used to key on `connection.name.toLowerCase().trim()`, so two
different people called Rahul at one event collapsed into one and the same person spelled two
ways became two. `markFollowUpComplete()` matched `c.name === connectionName` — exact, case
sensitive, first match wins — so the Done button silently no-opped **forever** on the second
person with a given name, because `ConnectionSchema` is `{ _id: false }` and there was nothing
better to address them by. Grouping is now by `contactKey` (which prefers a scanned LinkedIn
slug) and completion is by `Contact._id`, via `completeContactFollowUp()`.

**UPDATE 2026-10-28 — repeat grouping now follows persisted Person identity**, with a legacy key
fallback. A prior LinkedIn capture and a later stable-card capture can have different primary keys
for the same Person. Legacy tracker aliases bridge only unambiguous owned evidence; weak names never
bridge into card-backed identities. Coerce a pasted LinkedIn URL before deriving its key, and retain
raw tracker event IDs when joining titles: populating a pruned Event erases the ID and invents a
second event through the tracker-row fallback. `diag-repeat-card-identity.ts` measured all three
regressions after the fixes; its fixtures also assert cross-recipient exclusion.

Every function here **unions both stores** and tags each result with
`source: 'contact' | 'tracker'`, so nothing disappears while
`migrate-connections-to-contacts.ts` has not been run yet; `POST /api/phase6/follow-ups`
accepts `{ contactId }` or the legacy `{ trackerEntryId, connectionName }` for the same reason.

> **A union is not enough on its own — after migrating, the person is in BOTH stores.** Measured
> against a real fixture: a migrated connection appeared TWICE in the follow-ups strip (and so
> twice in the digest email), and `detectRepeatConnections` claimed "met at 2 events" for somebody
> met once. Two causes, both fixed:
> 1. The overlap is now suppressed exactly, not guessed at from names. The migration writes the
>    deterministic clientId `migrated:<entryId>:<index>`, so `migratedClientIds()` computes which
>    legacy rows already have a Contact and skips them. The Contact wins, because it is the row
>    with a real `_id` to address.
> 2. Repeat detection identifies the EVENT as `folder.eventId ?? folder._id`. Keying on the
>    folder id alone made a migrated contact and its legacy twin look like two events — and would
>    also have counted two folders for one event as two events.

> **The two follow-up windows used to disagree**, which is why
> `getPendingFollowUps(userId, { includeUpcomingDays })` takes an explicit parameter. This
> function selected `followUpAt <= now` (OVERDUE) while the digest selected `now … now+3 days`
> (UPCOMING) — so an overdue follow-up reached the dashboard but never the inbox, and
> `diag-tracker-flow.ts` has to backdate its fixture to test anything. Default 0 preserves
> overdue-only; the digest passes 3.

> **`getTargetCompanies()`, `addTargetCompany()` and `removeTargetCompany()` were DELETED, not
> extended.** The getter returned the module-level array **by reference**, so the adder mutated
> a process-global shared by every user of the deployment, and the remover discarded its own
> result. All three were uncalled. Per-user targets now live on `User.targetCompanies` and are
> read by `lib/contacts/service.ts#getTargetCompanies`. `isTargetCompanyEvent()` stays here and
> deliberately reads the default list, because it judges a shared event corpus at ingest time
> where there is no signed-in user.

### 9. Scan & contacts (`lib/scan/`, `lib/models/{Folder,Contact}.ts`)

Capturing the people you meet at an event by scanning a QR code, into a per-event
**folder** you can read as a table and export as CSV.

Surfaces: `/scan` (camera), `/folders` and `/folders/[id]` (the table), `/card` (show your
own code), plus two **public** pages — `/c/<token>` (somebody's card, opened from a QR by a
stranger with no account) and `/f/<token>` ("add yourself to this folder"). Neither public
page may ever be nested under a prefix listed in `proxy.ts`'s `PROTECTED`, which matches by
`startsWith`; `/card` is safe only because `'/c/abc'.startsWith('/card')` is false.

The scanner is `zxing-wasm@3.1.3`, self-hosted from `public/wasm/` by
`scripts/copy-wasm.js` (wired to `postinstall`). **That self-hosting is mandatory, not
tidy:** the shipped dist has no CDN fallback and resolves the `.wasm` relative to the
script URL, which under Turbopack is `/_next/static/chunks/` — so without the `locateFile`
override the first scan 404s, and only in a production build. Measured: 1,093,289 bytes
raw, 349 KB brotli, 445 KB gzip. A native `BarcodeDetector` fast path exists but is gated
behind a **runtime self-test that decodes a known QR**, because on iOS with the Shape
Detection flag on the global exists and does not work (WebKit 281848).

> **Verified first-hand on 2026-08-23, not just inferred.** Pointing the scanner at a real
> LinkedIn QR decoded
> `https://www.linkedin.com/in/naga-sai-rahul-vudumula-93419524b?fromQR=1` — exactly the
> shape the 19-sample sweep predicted, on the current app build. The slug became
> `contactKey: li:naga-sai-rahul-vudumula-93419524b`, `guessNameFromSlug` dropped the
> trailing `93419524b` and offered "Naga Sai Rahul Vudumula" as an editable guess, and
> `rawPayload` kept the string verbatim including `?fromQR=1`.

> **The same test found a real bug worth remembering: a scanner re-detects the code it just
> saved.** After "Save & scan next" the camera is still aimed at the same QR, the loop picks
> it up within ~100 ms, and the obvious next tap files that person twice — which is how two
> identical contacts appeared during verification. `clientId` idempotency cannot catch it,
> because each capture legitimately mints a new one. `app/scan/page.tsx` therefore ignores a
> payload identical to the one just saved for 10 seconds.

**What a LinkedIn QR contains — measured, and the fact the whole design rests on:**

```
https://www.linkedin.com/in/<public-vanity-slug>?fromQR=1
```

19 independently published "My code" screenshots were decoded during research, spanning
**Jun 2018 → Mar 2026**, iOS and Android, six locales, with **zero structural variation**.
No opaque token, no `/qr/` route, no `mwlite` form, no embedded vCard — and **no name**.
So the vanity slug is a globally unique identity available offline with no network call,
and the name must come from the person or from the vCard. Of those 19 slugs only ~5 were
hyphenated enough to guess a name from and ~4 contained no name at all
(`ebusinesstutor`, `iraklizv`), which is why `guessNameFromSlug()` declines far more often
than it fires and why anything it returns is flagged `nameIsGuess`.

> **We never fetch linkedin.com.** LinkedIn's User Agreement forbids software "to scrape
> or copy the Services, including profiles and other data from the Services" and
> robots.txt terminates in `User-agent: * / Disallow: /`. It also does not work: measured,
> `curl` of a profile returns **HTTP 999** and headless Chromium from the same address is
> sent to `/authwall`, so a Vercel or Actions fetch gets nothing. There is no API
> substitute — LinkedIn's self-serve endpoint returns only the *authenticated member's
> own* profile. (*hiQ v. LinkedIn* found scraping public pages is not a CFAA violation,
> but hiQ still lost on breach of the User Agreement.) Enrichment is out, permanently.

> **Conference badge and ticket QRs carry no contact data.** Verified per platform:
> HasGeek is exactly **16 chars** (an 8-char `puk` + 8-char `key`, both random URL-safe
> base64); Meetup an opaque per-RSVP token readable only by their organiser app, valid 1 h
> before → 24 h after; KonfHub and Luma server-side ids; Bevy undocumented; FOSS United a
> URL carrying a ticket id. None lets a third party recover who the attendee is. So
> "scan a badge, get a contact" is not buildable on any platform, and the parser's job is
> to **recognise a ticket and say so** rather than save a person named `aB3xK9pQmZ2vL7wR`.
> The same applies to the UPI payment codes that are everywhere in India.

`parseScanPayload()` (`lib/scan/parse-payload.ts`) is a cascade shaped like
`universal.ts` — most structured format first, never throws, and **always keeps `raw`**,
so a payload shape we do not understand today can be re-parsed from stored documents
tomorrow. Order: vCard → MECARD → recognised-not-a-person (Wi-Fi, UPI, calendar, geo) →
mailto/tel → ticket → LinkedIn/X/GitHub/URL → text.

The vCard parser (`lib/scan/vcard.ts`) is 200 lines rather than a `split('\n')` because
each of its documented traps corrupts data *silently*: unfolding, QUOTED-PRINTABLE soft
line breaks (a trailing `=`), splitting compound values on unescaped semicolons only,
Apple's `item1.URL` + `X-ABLabel` grouping, case-insensitivity, and CHARSET decoding.

**Two identity fields, and both differ from `Event`'s on purpose:**

- **`Contact.contactKey`** (`lib/scan/contact-key.ts`) — `li:<slug>` > `em:<email>` >
  `ph:<last 10 digits>` > `nm:<name>`, tier-prefixed so two tiers can never collide.
  Unlike `Event.clusterKey` it is **recomputed when a source field changes**, not frozen:
  an event's identity is fixed at ingest, a person's sharpens as you learn their LinkedIn.
  Phone uses the last 10 digits because `9876543210`, `+919876543210` and `09876543210`
  are one number.
- **`Contact.clientId`** — a client-generated UUID, unique on `{ userId, clientId }`.
  It is the idempotency key for offline sync: the create endpoint must treat a duplicate
  as **success returning the existing document**, not a 409, or a replayed queued scan
  duplicates people.

> **Contacts are a top-level collection, not `TrackerEntry.connections[]`,** for four
> independent reasons: `eventId` is `required` (so the subdocument cannot hold anyone met
> at an event the scraper has never seen — Google I/O Connect is not in the corpus);
> `ConnectionSchema` is `{ _id: false }` so there is no stable id, which is why
> `markFollowUpComplete()` matches on `name` and silently no-ops on the second person with
> that name; the only write path is `PUT /api/tracker/[id]` doing `{ $set: body }` with
> the edit modal sending its **entire** local array, so every save is a full-array replace
> and a queued offline scan replayed against a stale base array **drops contacts**; and
> you cannot put a unique index on a subdocument array element.

> **Every `Contact` write must go through `findOne` + assign + `.save()`.** The
> `contactKey` hook is `pre('validate')` — mandatory, because Mongoose registers its own
> validation as the first pre-save middleware so a `pre('save')` hook filling a `required`
> field never runs — but `pre('validate')` **does not run on `findOneAndUpdate`**:
> `runValidators` invokes Mongoose's separate update-validator helper, not document
> middleware. `scripts/diag-contact-identity.ts` asserts the document path, including
> that a document which never supplied `contactKey` still validates.

`Folder` denormalises its own name, date and venue and treats `eventId` as a **soft**
link, because `pruneStale()` deletes events 7 days past on every scrape without touching
anything that references them — dangling refs are normal, and
`getPendingFollowUps` already 500s on one by reading `entry.eventId.title` with no null
guard. `scripts/cleanup-duplicate-clusters.ts` repoints `TrackerEntry` when it collapses a
cluster and must repoint `Folder.eventId` too.

The CSV export (`lib/scan/csv.ts`) escapes **spreadsheet formula injection** — a cell
beginning `=`, `+`, `-`, `@`, tab or CR is executed as a formula by Excel and Sheets, and
every cell here comes from a QR code somebody else generated. It also emits a UTF-8 BOM,
without which Excel on Windows mangles non-ASCII names. The route serving it must send
`Cache-Control: no-store` — do **not** copy the ICS route's `public, max-age=3600`, since
that is a shared calendar and this is one person's private contact list.

**Offline capture** (`lib/scan/outbox.ts`) writes every scan to **IndexedDB first**, then
posts. `POST /api/contacts` and `POST /api/contacts/sync` are idempotent on `clientId` and
answer a replay with **200 and the existing document, never 409** — that is the whole reason
a queued scan can be retried on a saturated conference network without duplicating anybody.
The queue is app-level, not in the service worker, because `sw.js` returns early for every
non-GET request, has no Background Sync wired (and iOS has none), **deletes every
non-current cache on activate** (so Cache Storage would lose the queue on a version bump),
and exposes no page↔worker channel.

> **`sw.js` is v3, and the bump fixed a real cross-account leak.** v2 cached every successful
> API GET into an origin-wide cache and sign-out did not purge it, so signing out, signing in
> with a different Google account and going offline served the PREVIOUS user's tracker
> entries and contacts. v3 makes every private API path **network-only** and adds a
> `purge-caches` message the app sends before `signOut()`. The cost, stated plainly: private
> data can no longer be read offline. Unsynced captures are unaffected — they live in
> IndexedDB, which the cache sweep cannot touch.

> **`viewportFit: 'cover'` is set in `app/layout.tsx` and it is global.** Without it
> `env(safe-area-inset-*)` resolves to 0 everywhere, which is why the mobile bottom nav's
> `max(6px, env(safe-area-inset-bottom))` was always just 6px. The scan and card screens are
> full-bleed and need the real insets — but changing it affects **every** page, so re-check
> the feed and tracker after touching it.

> **A `User` row can be missing for a valid session, so use `ensureUser()`
> (`lib/user-record.ts`) rather than `findOne`.** `User.email` is unique, so the sign-in
> upsert `findOneAndUpdate({ googleId }, { email }, { upsert: true })` throws E11000 whenever
> that email already exists under a different googleId — and `auth.ts` used to catch, log and
> continue, leaving no row at all. The dev-only provider hits this on **every** sign-in for an
> account that has also used real Google, because its googleId is `devlogin:<email>` rather
> than the Google `sub`. Found when `/api/me/card` returned 404 for a perfectly good session.

> **NEVER USE `sparse` ON A COMPOUND UNIQUE INDEX. Use `partialFilterExpression`.** On a compound
> index, `sparse` omits a document only when **every** indexed field is missing. Any always-present
> field in the key — `userId`, here — means every document gets indexed, with `null` standing in for
> the field you meant to skip, and `unique` then permits exactly ONE such row.
>
> This shipped, and it capped every user at **one folder**. `{ userId, clientId }` was declared
> `{ unique: true, sparse: true }`; folders created in the app carry no `clientId`, so the second
> one always collided:
>
> ```
> E11000 duplicate key error index: userId_1_clientId_1 dup key: { userId: "1001028…", clientId: null }
> ```
>
> One folder per event is the core of this feature, and it was capped at one folder, full stop.
> `POST /api/folders` made it worse by assuming every 11000 was the `{ userId, slug }` name clash
> and answering **"You already have a folder with that name"** — naming the only thing that was not
> wrong. A duplicate-key handler must branch on `err.keyPattern`, or a schema bug gets reported as
> user error. Fixed with `partialFilterExpression: { clientId: { $type: 'string' } }`.
>
> **A schema edit alone does not fix a deployed database.** Mongoose creates a missing index and
> otherwise leaves an existing one exactly as it found it — `createIndex` with different options on
> the same key raises IndexOptionsConflict rather than migrating. Run
> `scripts/migrate-folder-clientid-index.ts --apply`.
>
> `Contact` is unaffected: its `clientId` is `required`, so a plain unique compound index is right
> there. **`Source.index({ kind, handle }, { unique: true, sparse: true })` is the same shape and is
> latent** — it survives only because its 76 handle-less rows also lack `kind`, so `sparse` really
> does omit them. The first row with a `kind` and no `handle` will collide with the next one.

> **WHAT THE SCAN FEATURE DOES NOT DO YET (measured 2026-08-24).** Capture works and has real
> usage — an `"api days"` folder holding a `qr-linkedin` contact under a real Google `sub`,
> captured through the production path. **Recall does not.** None of the following exists, and
> every one is UI-only work against a data layer that already supports it:
>
> - ~~**No cross-folder view of people, and no search.**~~ **BUILT 2026-09-06 — `/people`.** See §11
>   below. `GET /api/contacts` now takes `q`/`company`/`tag`/`folderId`/`targetOnly`/`followUpDue`/
>   `repeatOnly` plus pagination, and `/api/contacts/facets` counts each dimension from the same
>   `buildContactFilter()`.
> - ~~**Repeat connections are surfaced NOWHERE in the scan/folder UI.**~~ **BUILT** — the `met N×`
>   badge on `/people`, from `contactKeyEventCounts()`. Note it counts distinct EVENTS
>   (`folder.eventId ?? folder._id`), not folders, so two folders for one event is not two meetings.
> - ~~**No folder rename, delete or archive.**~~ **BUILT 2026-09-06** — `FolderSettingsSheet` on
>   `app/folders/[id]`. Archive is offered ABOVE delete and is what the copy steers toward, since it
>   does everything "get this off my list" means and destroys nothing. Delete states the number of
>   people it will take with it BEFORE the confirm — the cascade is right (a contact records "who I
>   met at this event") but it is the one irreversible action in the feature. A rename onto an
>   existing name is a 409 reported AS a name clash, which is only possible because the route's
>   duplicate-key handler branches on `keyPattern`.
> - ~~**No move-contact-between-folders**~~ **BUILT 2026-09-06** — a folder picker in the edit sheet
>   on `app/folders/[id]`, for a SYNCED contact. It moves immediately rather than on Save, and is
>   hidden for a *queued* capture: that has never reached the server so there is nothing to PATCH,
>   and those are moved from the stuck-captures list on `/folders` instead, which rewrites the record
>   in IndexedDB. Archived folders are offered too — the list route's param is `archived`, NOT
>   `includeArchived`, and the wrong name fails silently by returning fewer folders.
> - ~~**`Contact.tags[]` has no input.**~~ **BUILT** — `TagField` in `ContactFields.tsx`, so it
>   appears in both the capture sheet and the folder editor from one definition, plus bulk apply on
>   `/people`. Tags are canonicalised by `canonicaliseTags()` because a tag is a facet KEY.
> - ~~**A pending (unsynced) capture cannot be edited or discarded**~~ **BUILT 2026-09-06** —
>   `updateQueuedContact()` writes back to IndexedDB, so the folder edit sheet now saves a pending row
>   instead of refusing it. It CANNOT be a PATCH: a pending row's id is `pending:<clientId>`, so the
>   old path hit `/api/contacts/pending:<clientId>`, which cannot resolve, and then rolled back
>   against an array that never held the row — a silent no-op behind "Could not save that change".
>   The draft goes through `queueContact`, so a tag typed offline gets the same canonicalisation as
>   one typed online and lands in the same facet bucket. `blocked` is cleared, because the previous
>   verdict was about a record that no longer exists.
> - ~~**CSV export is a bare `<a>`**~~ — still true of the FOLDER export. `/people`'s export is a
>   `fetch` with a real pending state whose route answers JSON on 500, so a failure cannot navigate
>   the user to a raw error page and lose their filtered view. Copy that shape when fixing the
>   folder one.

> **`Folder.eventId` IS ALWAYS NULL IN PRACTICE, WHICH MAKES CORRECT CODE UNREACHABLE.** Nothing in
> the UI links a folder to a corpus event. So the `folder.eventId ?? folder._id` branch in
> `detectRepeatConnections()` — added specifically so a migrated contact and its legacy twin are
> not counted as two separate events — can never take its better half. Consequence today: two
> folders for one event still count as two events, and one folder per event is the only shape that
> behaves. The logic is right and is untestable through the product. **Any fix starts with a UI
> that SETS `eventId`, not with the detection code** — that is the trap, because the detection code
> is what looks wrong.

> **UPDATE — a UI that sets it now exists, so the paragraph above is history for NEW folders only.**
> Moving a tracker entry to **Confirmed** or **Attended** auto-creates a folder for that event via
> `ensureFolderForEvent()` (`lib/contacts/service.ts`), wired into `PUT /api/tracker/[id]`, and that
> path DOES set `eventId`. So `detectRepeatConnections()`'s better branch is finally reachable — for
> folders created that way. Every folder made by hand still has `eventId: null`, and the three in the
> database as of 2026-08-24 all do, so the trap above still applies to them. There is no backfill:
> guessing which event a hand-named folder meant is not something a script should decide.
>
> `ensureFolderForEvent` has three outcomes and the third is the interesting one — **`adopted`**.
> `{ userId, slug }` is unique, so if the user already made a folder with that event's name by hand,
> creating would throw E11000; it links the existing folder to the event instead. The manual and
> automatic paths converge on one folder per event rather than racing to own it, and nobody ends up
> with "Databricks Hackathon (2)". The other two are `created` and `linked` (already linked, do
> nothing — idempotent, so Confirmed → Attended → Confirmed makes exactly one folder).
>
> It is **non-fatal by design**: the status change has already committed and is what the user asked
> for, so a folder failure is logged, not turned into a 500 that makes a successful move look broken.
> And note the side effect on tooling — `diag-tracker-flow.ts` moves through Confirmed and Attended,
> so it now creates a folder and had to learn to delete it (matched on `eventId`, never on name,
> which would also delete a hand-made folder for the same event).

> **`public/sw.js` CANNOT BE VERIFIED UNDER `npm run dev`.** `app/layout.tsx` unregisters every
> service worker and deletes every cache in development, so offline behaviour needs a production
> server — `node scripts/start-verify.js` serves one on its own port and build dir. Three checks
> constitute verification: (1) a private API GET such as `/api/folders` or `/api/events` must never
> be written to a cache, so offline it **fails** rather than serving a copy — that is the fix
> working, and losing offline reads of private data is deliberate; (2) after `signOut()`,
> `caches.keys()` is empty; (3) sign out, sign in with a **different** Google account, go offline,
> and confirm the first account's contacts are unreadable — the leak this exists to close.
>
> **STATUS 2026-09-06 (v4): checks 1 and 2 PASS, check 3 is still not done.** Measured against a
> production build with the worker in control: the only cache present was `pulseblr-static-v4` (no
> v3 name survived the bump), fetching `/api/events` and `/api/contacts` through the controlling
> worker left **zero** private entries in it while `/manifest.json` and the icons were cached, and a
> `purge-caches` message emptied `caches.keys()`.
>
> Check 3 remains open and cannot be done the same way: a production build has no `DEV_LOGIN` — that
> guard is `NODE_ENV !== 'production'`, working as designed — so there is no way to sign in as two
> accounts on the server where the worker runs. Note its MECHANISM is check 1, which now passes:
> nothing private is ever written, so there is nothing for a second account to read. Check 3 is the
> end-to-end confirmation of that, not an independent risk.
>
> Two smaller gaps, both still open: `/tracker` was never re-checked under the global
> `viewportFit: 'cover'`, and `lib/security/rate-limit.ts` was never driven to a live 429 (11 rapid
> POSTs to `/api/intake/<token>` should give ten 201s then a 429 carrying `Retry-After`).

> **VERIFYING IN ISOLATION WHEN OTHER SESSIONS SHARE THIS CHECKOUT.** **`git stash` is unsafe
> here** — it silently captures other sessions' uncommitted work, and a later `pop` either
> conflicts or reverts edits made in the meantime. Learned the hard way: a `--keep-index` snapshot
> swallowed another session's `app/page.tsx` fix, and the `pop` failed because that file had moved
> on. Use a throwaway worktree instead: `git worktree add --detach`, junction `node_modules` from
> the main checkout, and **copy `.env.local` in** — a worktree otherwise reports every credential
> unset. Then run **`next dev --webpack`**: Turbopack rejects a junctioned `node_modules` with
> "Symlink … points out of the filesystem root" and every request hangs. **Warm the routes with
> `curl` before running any diag script** — a cold webpack compile of `/api/auth/csrf` exceeds
> their `AbortSignal.timeout(45000)` and reads as a failure. And **never `npm run build` against a
> `.next` that a dev server is using**: it replaces the route manifest underneath, producing
> phantom 404s on routes that exist (observed: 7 false FAILs in `diag-api-auth.ts` on
> `/api/me/card` and `/api/folders/[id]*`).

### 10. Digest (`lib/notifications/`)

`generateDailyDigest()` assembles new events (24 h), upcoming deadlines, tracker updates, follow-up reminders, and **unhealthy sources** — a source that silently stops producing events is reported rather than quietly shrinking the feed.

Scheduled digests and reminders pass the GitHub Actions `GMAIL_USER` secret, or the existing
`EMAIL_FROM` secret when absent, to the app as `EMAIL_FROM`. An explicit
`@gmail.com` mailbox selects Gmail SMTP via Nodemailer (`pulseblr-smtp` npm alias) and
`GMAIL_APP_PASSWORD`. A custom domain uses Resend and `RESEND_API_KEY`.
A blank or shared `resend.dev` sender is blocked before a subscriber run claims a send.
Neither job switches providers on error. Both keep the database claim when acceptance is uncertain.
The 15 December 2026 review of [run 49352991183](https://github.com/Rahul21sai/PULSEBLR/actions/runs/49352991183)
confirmed a blank sender stopped the run before delivery. **Verify sender only** authenticates
to Gmail SMTP or reads Resend domain status with only the mail secrets. It never runs the
delivery step. Sending-only keys require manual domain
confirmation in Resend. See [the repair steps](README.md#repair-a-failed-subscriber-digest).
Use the masked `DIGEST_TEST_EMAIL` secret and the test-recipient checkbox for a single-account
workflow check; a dry run does not prove delivery. Email, push and morning-after reminder CLI
summaries show totals and fixed outcome labels only. Addresses, private folder titles,
provider errors and raw exception objects do not belong in public Actions logs.

### 11. People — everyone you have met (`app/people/`, `lib/contacts/query.ts`)

Capture worked and recall did not. `/folders` answers "who did I meet at this event", which is the
right question on the day and the wrong one a week later — by then you want "who do I know at
Razorpay". `GET /api/contacts` had always been able to serve every contact across every folder and
**nothing consumed it**: there was no `app/people`, and the nav item labelled "People" pointed at the
folder list.

**TWO KINDS OF TAG, SIDE BY SIDE, DELIBERATELY NOT MERGED.** This is the central design decision.

- **Company** — `Contact.companies[]`, resolved against the registry by `lib/companies/resolve.ts`.
  Trustworthy: a name only lands there when the resolver could justify it, and `strength` governs
  how freely each name may match.
- **Tag** — `Contact.tags[]`, typed by the user. For the long tail the registry cannot cover:
  Bengaluru has thousands of employers and the registry knows 375.

One rail for both would be less code and would destroy the distinction between "the registry
recognised this employer" and "somebody typed this".

> **CONTACT TAGS MUST NOT REACH `resolveCompanies()`, and they used to.** `deriveContactMeta()`
> forwarded `tags`, and `resolve.ts` scores a tag match at **60 with no `strength` gate** — above the
> title branch's 50, which *is* gated on `distinctive`. So a label the user typed counted as stronger
> company evidence than an event title, and every ambiguous registry name became reachable from it.
> Measured against the real resolver:
>
> ```
> ['embedded','arm'] → ['Arm']      ['shell']  → ['Shell']
> ['slice']          → ['slice']    ['target'] → ['Target']
> ['visa']           → ['Visa']     ['setu']   → ['Setu']
> ```
>
> A hardware engineer tagged `embedded, arm` was filed under the company **Arm**. Same class as the
> documented `Docker` → "SriVidya Tradition" leak, from the one direction `strength` cannot defend.
> And self-defeating: custom tags exist *precisely* for employers the registry does not know, and
> forwarding them laundered that free text back into the facet meant to be trustworthy.
>
> The two `tags` are not the same thing despite the shared name — on an `Event` they are
> organiser-supplied topic tags, where 60 is reasonable; on a `Contact` they are one person's private
> labels. Severed at the contact seam. Re-run `backfill-contact-companies.ts --apply` after touching
> this.

`lib/contacts/query.ts` is the single filter builder, shared by the list, its `countDocuments` and
the facet route — the arrangement `lib/events/query.ts` establishes so a chip cannot say 12 and show
9. **Each facet counts with its OWN dimension dropped**, so picking Razorpay still shows what
switching to Postman would give; counting with the filter applied shows zero everywhere else and
makes the rail useless for changing your mind.

> **Search is a REGEX, not `$text`.** Only one text index is permitted per collection and `Contact`
> has none; and `$text` matches whole words, so it returns nothing for "razor" until you finish
> typing "razorpay". Both reasons are sufficient on their own.

> **A tag is a FACET KEY, not a label** — hence `canonicaliseTags()` (lowercase, trim, collapse
> whitespace, dedupe, cap 40). `"AI/ML"` and `"ai/ml"` were not untidiness, they were two chips for
> one idea silently splitting a person's cohort in half with nothing on screen to suggest it. It is
> called from exactly one place (`pickWritable`), which is what makes scan, manual add, PATCH and the
> offline drain agree — a tag typed offline and synced hours later must land in the same bucket.

> **`tags` AND `companies` CAN NEVER SHARE ONE INDEX.** MongoDB refuses two array fields in a single
> key ("cannot index parallel arrays") and refuses at **write** time, on the first contact that has
> both — so it presents as contacts failing to save, not as an index that would not build. They are
> `{userId,tags,scannedAt}` and `{userId,companies,scannedAt}`, two indexes, on purpose.
> **And no `sparse` on either**: both fields default to `[]`, which indexes as the missing-key
> sentinel, so `sparse` would omit most rows and be useless for the unfiltered listing they exist to
> serve. (A second, distinct way that option misleads — the first capped every user at one folder.)

> **`{userId, folderId, scannedAt}` cannot serve the cross-folder list.** A compound index only
> supplies a sort from a prefix, and with `folderId` absent from the filter — the whole point of a
> combined view — `scannedAt` is unreachable, so the query sorted the user's entire contact set in
> memory. Tolerable now, a hard failure at the 32 MB in-memory sort limit.

Tag vocabulary lives on `User.contactTags`, following `targetCompanies` exactly, and the facet is the
**union** of that with `Contact.distinct('tags')` — each half covers the other's gap. `distinct`
alone cannot represent a tag created but not yet applied to anybody (so the create button looks
broken); the stored list alone misses a tag that arrived on a contact without going through the
vocabulary. Read it with `ensureUser()`, never `findOne`.

Two defects found by verifying rather than reasoning, both worth knowing:

> **A ROUTE MODULE MUST NEVER BE IMPORTED FROM ANOTHER ROUTE MODULE.** `/api/contacts/export`
> imported `COLUMNS` from `app/api/folders/[id]/export/route.ts`. Legal TypeScript; it put **every
> `/api/*` path into a 404**, including `/api/auth/csrf`. A route file is a framework entry point, and
> importing one from another puts it into a second module graph. The symptom is indistinguishable
> from the phantom-404s §9 records for building into a `.next` a dev server is using — both read as
> "routes that exist return 404" and the causes are unrelated. Shared column set now lives in
> `lib/contacts/export-columns.ts`.

> **REPOINTING THE "People" NAV MADE AUTO-CREATED FOLDERS INVISIBLE, and it was reported as a
> different bug entirely.** The nav item used to go to `/folders`, which lists FOLDERS. It now goes
> to `/people`, which lists CONTACTS. Confirming an event in the tracker auto-creates an EMPTY
> folder — so after the change that folder appeared nowhere on the page the user opens to look for
> it, including in the Event rail, because those chips come from an aggregate over contacts and a
> folder with none produces no bucket.
>
> It came in as "adding an event by hand and moving it to Confirmed is not creating a folder". It
> was creating the folder, with the right `eventId`, every time. `scripts/diag-tracker-folder.ts`
> walks Event → TrackerEntry → Folder and prints which link is actually missing; run it before
> believing a folder-creation report, because the real answer that day was
> `status=Shortlisted triggersFolder=false` — the card had never reached a folder-creating status,
> and nothing on the board said which ones do (the Confirmed and Attended headers now carry a
> `folder` badge driven by `FOLDER_ON_TRACKER_STATUS`).
>
> The general lesson: **a page named after a noun must show that noun even when it is empty.** Empty
> folders are now facet buckets at count 0, the same treatment `tagVocabulary` gets, for the same
> reason — a thing the user just made has to be visible or the button that made it looks broken.

> **`FOLDER_ON_TRACKER_STATUS` LIVES IN `lib/tracker/validate.ts`, NOT `lib/contacts/service.ts`.**
> The kanban board needs it to label columns and is a client component; `service.ts` imports mongoose
> and every model, so importing from there would pull all of it into the browser bundle. `validate.ts`
> is pure — mongoose appears only in its comments — which is the same property that lets
> `lib/models/TrackerEntry.ts` import `TRACKER_STATUSES` from it without a cycle. `service.ts`
> re-exports it so no existing importer changed.

> **`repeatOnly` is a TWO-STAGE query, not a post-filter.** "Have I met this person before" is a
> property of a group sharing a `contactKey`, so it cannot be one predicate. The first attempt
> filtered the page after the query: the list correctly narrowed to two rows while the heading beside
> it still read "6 people", because `countDocuments` had run against the unfiltered filter — and
> pagination was broken too. Now `contactKey: { $in: repeatKeys(counts) }`, so the count and
> "load more" are simply correct.

---

### 12. User-added events (`Event.createdByUserId` / `visibility`)

A user can add an event the corpus cannot know about — an internal hackathon, a reading group — and
either keep it to themselves or offer it to everyone.

- `visibility: 'private'` — only its owner. Any signed-in user. The common case.
- `visibility: 'pending'` — submitted for the shared feed, awaiting review. Owner + admin only.
- `visibility: 'public'` / **absent** — in the shared corpus. Setting it is **admin only**.
- `createdByUserId` — absent on everything the scraper produced.

**ABSENCE IS THE LOAD-BEARING STATE.** ~1500 documents predate both fields. Every ownership predicate
is written `createdByUserId: { $exists: false }`, and every visibility filter carries an explicit
`{ visibility: { $exists: false } }` arm. **Omitting that arm does not narrow the feed, it empties
it** — for everyone, signed-out included. It is the arm somebody deletes as redundant.

> **THE DERIVED KEYS ARE NAMESPACED BY OWNER, and that is the defence — not the lookup guards.**
> `clusterKey` is normalized title + IST day with no source in it, so a hand-entered "React Meetup"
> shares a key with the scraped one **by construction**. What follows is not a duplicate card, it is
> silent loss: ingestion finds the user's row first, `mergeInto` overwrites its description, venue,
> categories and `isTechEvent`, `Event.create` is never reached, and the merge counts as a success.
> If the user's row was private, the whole city loses that event and the scrape reports no error.
>
> The four lookups are guarded *and* `mergeInto` refuses outright on an owned document *and* the key
> is namespaced — three layers, because "remember to exclude owned documents" is a rule a fifth call
> site will break. `generateDedupHash` folds the owner in too: it is unique-indexed and every manual
> event has `source: 'manual'`, so two different users adding the same event computed the identical
> hash, and the 409 branch handed the second user the first one's document.
>
> **Cost, stated plainly:** an approved public user event keeps its namespaced key, so if the scraper
> later finds the same event there are two cards. A visible duplicate rather than invisible loss, and
> review is where somebody notices it is already in the corpus.

> **`pruneStale()` WOULD HAVE DELETED EVERY HAND-ENTERED EVENT.** It selects on
> `startDateTime < 7d ago AND lastSeenAt < 7d ago`, and `lastSeenAt` is only ever refreshed by
> `ingestEvents()`. Nothing re-reports a user's own event, so it is frozen at creation — for the
> normal case (entered more than a week before it happens) **both arms are already true the instant
> it ends**. The row would be deleted at the 7-day mark with nothing to re-scrape. The user would see
> no error: `TrackerEntry.eventId` is `required` and `app/tracker/page.tsx` **drops** entries whose
> populate came back null, so the entry and its notes just vanish from the kanban. Now excluded, and
> user events are kept indefinitely — a hand-entered event is more like a `Folder` than a listing.

> **FIVE ID-ADDRESSABLE PATHS BYPASS THE FEED FILTER**, and each needed its own guard via
> `canViewEvent()`: `GET /api/events/[id]`, its `related` query, the **ICS** route,
> **`POST /api/tracker`**, and — found a day later, while checking whether a folder could be linked
> to an event — **`PATCH /api/folders/[id]`**, which accepts an `eventId` and copies the event's
> `startDateTime` and `venue` onto a folder the CALLER owns. That last one is a DURABLE copy,
> denormalised on purpose so the folder survives `pruneStale()`, so no later access-control change
> could claw it back. Four was the count after one audit; assume there is a sixth. The tracker one was worst — it turned id-guessing into a *durable* read,
> returning the populated document and re-populating it on every later `GET /api/tracker`, and
> moving the entry to Confirmed copies the private event's title and venue into a `Folder` the
> attacker owns. **A Mongo ObjectId is not a secret** (timestamp + counter, so neighbours are
> enumerable), and `related` needed no guessing at all. **Always 404, never 403** — a 403 confirms
> the row exists. The ICS route's `Cache-Control` is now conditional: `public, max-age=3600` for a
> shared calendar, `no-store` for a private event, which is the same distinction §9 records for the
> CSV export.

> **`public/sw.js` IS v4.** `/api/events` was not in `PRIVATE_API` because the feed was global. Once
> it returns the caller's private events, the v2 cross-account leak was back on that one path.
> **Cost: the event feed no longer renders offline at all.**

> **`POST /api/events` IS AN ALLOWLIST NOW, NOT A SPREAD.** `{ ...body }` was survivable while the
> route was admin-only; the moment any signed-in user can post it is three escalations — pre-claim a
> `dedupHash` so the next scrape merges the real event into a private row; set `visibility: 'public'`
> or somebody else's `createdByUserId`; set `spotlightAt` + `connectionScore: 100` and pin your own
> event to the home page. `lib/events/manual-input.ts` is pure and tested, and **only http(s) URLs
> are accepted** — `applyLink` is rendered straight into an `href`, so a `javascript:` URL there is
> stored XSS against every visitor and against the admin reviewing the submission.

> **`isTechEvent` IS DERIVED FROM `TECH_FLAG_CATEGORIES`, NOT `TECH_CATEGORY_NAMES`.** The old path
> spread the body and never touched the field, so every manual creation inherited the schema default
> of `true`. Deriving it from `TECH_CATEGORY_NAMES` was also wrong, and only showed up on
> verification: `Hackathon` is a *gathering* kind, so a hand-entered "Internal Hack Day" stored
> `isTechEvent: false` and did not appear in the default tech-only feed — the user adds their own
> event and it seems to vanish. `lib/llm/tagger.ts`'s keyword floor had always used
> `[...TECH_CATEGORY_NAMES, 'Hackathon']`; that set is now exported from `lib/event-types.ts` and both
> use it, so the app's two definitions of "tech" cannot drift again.

Review lives at `/admin` → **Submissions**, backed by `GET`/`PATCH /api/admin/submissions`. It has to
be a separate endpoint: once `/api/events` scopes to the caller, a pending submission owned by
somebody else matches none of its arms and is **invisible to the very person meant to approve it**.
Adding an admin branch to `buildEventFilter` would put a privilege check inside the one function every
public read path depends on.

> **Approve `$unset`s `visibility`; it does not set `'public'`.** The row ends in exactly the shape
> ~1500 scraped documents are in. A stored `null` would fail the `{ $exists: false }` arm and leave
> the approved event invisible — the trap §7 records for `spotlightAt`. **Reject sets `'private'`, it
> does not delete**: the user typed the event in, so it becomes their own event again and they keep
> whatever they tracked or scanned against it. `PATCH` is scoped to `visibility: 'pending'` in the
> **filter**, so it cannot flip an unrelated event public or re-decide a handled one.

---

### 13. Automation

`.github/workflows/daily-scrape.yml` is scheduled at 06:17 IST and `daily-digest.yml` at 08:00 IST. They run independently. GitHub can delay scheduled runs. Secrets: `MONGODB_URI`, optional `NVIDIA_API_KEY`/`NVIDIA_MODEL`/`CLAUDE_GATEWAY_*`/`ANTHROPIC_API_KEY`, and the email configuration in `daily-digest.yml`.

---

### 14. What landed 2026-09-10 — six parallel streams

Built as six agent streams on strictly disjoint file sets, then integrated and verified as a whole.
Each has its own commit message carrying the measurements; this section is the map, plus the traps
that are not obvious from any one file.

| Stream | Where | The one thing to know |
| --- | --- | --- |
| Meetup uncap | `lib/scrapers/adapters/meetup.ts`, `core/render.ts` | **The ICS cap is TEN, and the old comment claimed "every".** 72 of 285 groups sat on it. The fix needs **no browser** — events are server-rendered into `__NEXT_DATA__.__APOLLO_STATE__`. +993 events for +72 requests, measured over all 285 groups. |
| Person surface | `app/people/**`, `app/api/people/**` | One row per **human**, not per capture. Rows are clickable at last; merge, export and bulk tags exist. |
| Personalisation | `lib/events/relevance.ts`, `app/onboarding/**` | Topic is the **smallest** weight (AI/ML is 189 of 297 tech events); **area** is the biggest. `RELEVANCE_MULTIPLIER_FLOOR` exists because zero annihilates. |
| Reminders + typed capture | `lib/notifications/reminder-policy.ts`, `app/scan/page.tsx` | The `ReminderLog` row is **claimed before the send**. Consent is the flag **and** `onboardedAt`. |
| Control room | `app/admin/**`, `lib/admin/**` | The impact gate is **server-side** (409 unless `?force=true`), not the dialog. Every list is **ranked**, because a count without a rank under-reports severity. |
| MCP v1 | `lib/mcp/**`, `app/api/mcp` | Read-only, unauthenticated, **no new dependency**. Private-event exclusion is asserted **structurally** against `visibilityClause(null)`, not hoped for. |

> **SOFT DELETE: `{ deletedAt: null }`, NEVER `$exists`.** That predicate matches a null field AND an
> absent one, and both halves are load-bearing — absent must match because ~1500 documents predate
> the field (getting it backwards **empties** the feed rather than narrowing it), and null must match
> or a restore writing `$set: null` instead of `$unset` strands the row as invisible while every
> admin screen reports it restored. `notDeletedClause()` and `publicEventScope()` in
> `lib/events/query.ts`; `tests/soft-delete.test.ts` asserts the exact object, because both candidate
> predicates look plausible in review and no count over today's corpus can tell them apart.

> **THE PART OF SOFT DELETE THAT LOOKED LIKE IT WOULD JUST WORK.** The plan said undo needed no
> change, because `restore-document` already treats a duplicate-key failure as "already back in the
> corpus". **Exactly inverted for a soft delete:** the row never left, so `new Event(snapshot).save()`
> collides with the unique `dedupHash`, the handler answers **200 `already-present`**, and `deletedAt`
> is still set — an undo that reports success and leaves the event invisible for good, which nobody
> goes looking for. Undo now clears `deletedAt` on an existing row **first** and only falls back to
> re-creating from the snapshot when no row is there. The fallback is not dead code:
> `DELETE /api/events/[id]`, the plain non-audited route, still hard-deletes.

> **A NEW ARM ON `buildEventFilter` DOES NOT REACH EVERY READER.** Two "similar events" queries — in
> `GET /api/events/[id]` and the `/events/[id]` page — hand-roll their filter and spread
> `visibilityClause`, so they were structurally incapable of learning about soft delete. Without
> `publicEventScope()` they would keep offering a just-deleted event as a suggestion at the foot of
> every related page. **A hand-rolled event query spreads `publicEventScope`, not `visibilityClause`.**

> **`canViewEvent` NOW READS THREE FIELDS, AND AN INCOMPLETE `.select()` FAILS OPEN.** Every check in
> it treats absence as permissive, because absence genuinely is the common case for scraped rows — so
> a projection missing a field it reads does not throw and does not deny, it silently returns true for
> everything. `POST /api/folders` shipped exactly this bug once with `visibility`. Carry `visibility`,
> `createdByUserId` **and** `deletedAt`.

> **TWO STREAMS CONVERGED ON `preferences.onboardedAt` INDEPENDENTLY, and that is why reminders
> work.** The reminders stream reported that consent needs the flag *and* `onboardedAt` and that
> "nothing writes it yet, so zero reminders send" — true when it checked, and resolved by the
> personalisation stream landing alongside it: `PUT /api/me/preferences` stamps it server-side on any
> save, **including a skip**. Do not "simplify" consent to the flag alone: `DEFAULT_PREFERENCES
> .remindersEnabled` is `true` with a schema default, so the flag by itself silently opts in every
> account. `readPreferences()` is deliberately not used there — coercing absent → default → true is
> right for ranking a feed and wrong for mailing a person.

> **Correction, 19 December 2026.** Five tests reproduced a silent opt-in with the former reminder
> default. Both email choices now start off. `readOnboardingPreferences` clears the legacy defaults
> on GET and before PUT merges a first answer. An empty patch from Skip or the home prompt records
> `onboardedAt` for the feed while both email choices stay off. Returning users keep their saved
> choices on an empty patch. Keep the reminder sender’s checks for both a true flag and a valid
> timestamp. See `tests/onboarding-email.test.ts`.

> **`playwright` IS A devDependency, AND THE BUNDLE IS PROVEN CLEAN.** It is launched only on a
> GitHub runner, never on Vercel. Verified from the build rather than argued: the `render.ts` chunk is
> **1,743 bytes** (playwright-core alone is ~10 MB), its only two mentions of the word are our own
> call site and a warning string, and **0 of 81** dependency-trace files name the package.

> **A COMPLETED AGENT'S "NOT BUILT" LIST CAN BE STALE — CHECK THE CODE.** The control-room stream
> reported `GET /api/sources` as still unguarded and `PUT /api/sources/[id]` as having no allowlist.
> Both were wrong: `requireAdmin()` guards all four handlers and the PUT has a validator, fixed in
> `0463776`. It had read the plan rather than the route. Same class of error as the "there is no test
> runner" paragraph this file used to carry.

**Verified as a whole, not commit by commit:** `tsc --noEmit` exit 0 run bare, `npm run lint` 0 errors,
**1166 tests across 37 suites**, production build clean with 85 static pages, `npm audit` 0
vulnerabilities. The Person spine migration is applied: 22 Persons, 22 Contacts attached, 22 `met`
interactions, `diag-people-spine.ts` all 9 checks passing, and the backfill idempotent on re-run.

**Not built, deliberately:** follow-up message drafting (Phase 3 item 3 — the retention stream left it
rather than add a second unexercised path); the 36 Meetup groups still capped by the page's own 30-row
ceiling (needs GraphQL cursor pagination); `scripts/diag-landing-pages.ts`; and a "recently deleted" admin listing — undo is reached through the
audit log, so the partial index on `deletedAt` is currently unqueried and says so in its own comment.


---

### 15. What landed 2026-09-10, second batch — the events surface

Six more streams. Commits carry the measurements; this section is the map plus the traps.

> **RESOLVED 2026-09-10 (later the same day) — THE CLAUDE GATEWAY IS BACK, AND A SECOND BUG WAS HIDING BEHIND IT.**
> The base URL had moved off the beta host: `retired beta gateway → production gateway (/v1/chat-models)`. A new key alone did not fix it and reported
> `unrecognized gateway key` — the key and the base URL have to come from the SAME environment,
> so check the host before concluding a key is bad. `claude-sonnet-5` is in the 22-model list and
> `check-llm.ts` reports `Tagging: 2/2 via LLM`. NVIDIA is still dead at the account level and
> Anthropic is still unset, so the Claude gateway was then the ONLY working tier and there is no second net.
> Read the block below as the outage record.

> **EVERY LLM TIER WAS DOWN, AND THE KEYWORD FLOOR WAS PRODUCTION. Measured 2026-09-10.**
>
> | tier | status |
> | --- | --- |
> | Claude gateway | **401** `{"error":"Developer API key has expired"}` |
> | NVIDIA NIM | **410** `meta/llama-3.1-8b-instruct` — **end of life 2026-08-26** |
> | NVIDIA NIM | **404** on every candidate, *including models `GET /models` lists* — "Not found for account", so this is **account access**, not a stale model name |
> | Anthropic | `ANTHROPIC_API_KEY` unset |
>
> `check-llm.ts` reports `Tagging: 0/2 via LLM`. **699 events created since the EOL are 100%
> keyword-tagged**; 762 of 1616 corpus-wide carry the `tagConfidence: 0.6` fingerprint.
>
> **The floor did its job: 0 of those 699 have zero categories.** Nothing was dropped — which is
> exactly what §3's "an event is never dropped for want of a classification" promises, now
> demonstrated under real total provider failure rather than argued. The cost is coarser tags and
> `isTechEvent` derived from categories rather than judged.
>
> Three separate credentials need attention, and `NVIDIA_MODEL` alone will not fix it — no model on
> that account answers. `check-nvidia-models.ts` exists to choose one from evidence once access is
> restored. Note the **Claude gateway key expiring affects other projects that depend on it**, not only this one.

| Stream | Where | The one thing to know |
| --- | --- | --- |
| Card metadata | `lib/llm/tagger.ts` | `audience`/`perks`/`tier` derived in the **existing** batch-of-5 call. Five patterns were wrong and **measurement caught every one**. |
| Shelves + week strip | `app/page.tsx`, `app/components/shelves/**` | Two of the three specified shelves **had no data** and were refused. |
| Event page + speakers | `lib/events/score-reason.ts`, `speaker-match.ts` | The reason is **measured** from the scorer, not restated. Speakers can never create a `Person`. |
| Weekly digest | `lib/notifications/digest-schedule.ts` | `digestFrequency` was stored and unread. A fan-out from **one** address to N. |
| Area resolution | `lib/scrapers/core/geo.ts` | Three tokens were assigning the **wrong** area. 52.1% → 63.7%, ceiling 77%. |
| Folder bulk + date | `lib/scan/follow-up.ts` | A follow-up instant is **noon IST**, not midnight. |

> **"ENDS SOON" AND "FREE THIS WEEK" DO NOT EXIST, AND BOTH REFUSALS ARE MEASURED.** The plan
> specified them and was wrong twice, having correctly rejected `attendeeCount` at 3% coverage in the
> same table.
> · **`registrationDeadline` is a date on 0 of 1616 documents.** The 14 carrying the key hold explicit
>   nulls, all `source: 'manual'`. Only `devfolio.ts` and `unstop.ts` ever write it and neither has an
>   upcoming row. **Consequence: the digest's "registration deadlines" section is dormant** — it
>   guards on `length > 0` so it renders nothing, which is correct. Do not debug it as a bug.
> · **`isFree` is `{ type: Boolean, default: true }`**, so the spec's "84% coverage" is coverage of a
>   field whose DEFAULT IS THE VALUE BEING FILTERED ON. 247 of 279 upcoming tech events. A label that
>   excludes 11% is as uninformative as one that includes 3%.
>
> "Hosted by a company you follow" is real (12 upcoming tech events) but **impersonal**: all users
> carry the identical 14-name factory seed, 10 of those 14 have zero upcoming events, and the actual
> supply head (MongoDB, PyData Bangalore, Bitshala, Snowflake) is not in the default list. Its caption
> therefore NAMES the matched companies rather than claiming personalisation.

> **THE MOBILE SCROLL BUDGET WAS ALREADY BLOWN BEFORE THIS BATCH.** First ranked feed row at 390x844:
> signed out **1541 → 2259**, signed in 1792 → 2682 — and only **150/322px is the new sections**. The
> rest is Spotlight 436→482, Curated 412→441, and a 460px `Happening now` that did not exist at
> baseline. Deleting both new sections still leaves 1541. **Getting under ~1500 means cutting Spotlight
> or Curated**, which §7 records as un-hideable on mobile *because they subtract from "Coming up"*.
> That is an owner's decision, not a stream's.

> **A VOCABULARY VALUE WITH NO KEYWORD PATTERN IS AN UNREACHABLE CHIP.** `dinner` was missing from
> `PERK_NAMES` (34 upcoming rows name a dinner, meal, buffet or thali), and adding it without a tagger
> pattern made it a value nothing could produce — the "facet that can only render empty" problem moved
> inside the vocabulary. `tests/card-metadata.test.ts` catches it. The pattern is `dinners?|supper|thali`
> and nothing more: **`meal`, `buffet` and `catering` stay out** because they say food without saying
> WHICH meal, and `hasFood` stays deliberately broader. A perk list is a factual claim; a chip that lies
> to fill a facet is worse than an absent one.

> **THE SCORE REASON IS MEASURED FROM THE SCORER, NEVER RESTATED — and the bug that proves it had
> already shipped.** `/events/[id]`'s existing `WorthGoing` panel had COPIED the funnel regex, and the
> copy had fallen behind `FUNNEL_PATTERN` (no `demo class`, `trial class`, `placement`, `\d+% off`), so
> the page confidently explained a heavily-penalised coaching advert **without mentioning the penalty**.
> `score-reason.ts` calls `connectionScore` twice per term and differences, so changing a weight
> reorders the clauses with no edit there. A **marginal** delta would have failed silently: the score
> clamps, so every term reads 0 on a 100-point event. Weights are measured against a fixed anchor
> instead. Also removed: `EventRow`'s tooltip printed `score 93/100`, against §7's explicit rule.

> **NEVER AUTO-CREATE A `Person` FROM A SPEAKER.** `speaker-match.ts` imports exactly one thing — a
> type — so no mongoose, no model, and creating a row is not expressible in it. Matching requires two
> name tokens on both sides, EQUAL token multisets (no fuzzy distance, no initial expansion), and a
> disagreeing company is a veto; ambiguity declines. **The irreducible false positive is two real
> people sharing a name and an employer**, so the copy grades: corroborated reads "Met at IndiaFOSS",
> name-only reads "Same name as someone you met at" — an observation, not a claim about the reader's
> memory. No pronoun: `Person` has no gender field, and guessing from a name is wrong often and wrong
> in a way that stings.

> **A 44px OVERLAY ON A SMALLER CONTROL OVERHANGS `(44 - h) / 2` PER SIDE, SO NEIGHBOURS CONTEST THE
> BAND.** Hit-tested, not computed: two 32px icons at `gap-1.5` measured **38x44** and 44x44 — a tap
> aimed at one fired the other, worse than the small target it replaced. Two overhangs need `44 - h`
> between them, not half. That is why `ui.tsx`'s `Button` does **not** blanket-apply the overlay even
> though `sm` (32px) and `md` (40px) are both under the floor: the required gap is per-layout
> arithmetic no shared primitive can do for its callers.

> **`ui.tsx`'s `Button` SILENTLY DISCARDED A PASSED `className`.** It is part of
> `ButtonHTMLAttributes`, so `...rest` captured it and the spread ran *after*
> `className={buttonClass(...)}` — it did not fail to append, it **replaced the lot**, rendering a
> completely unstyled button. Latent (no caller passed one) and invisible in review because the type
> accepts it. Both `Button` and `ButtonLink` now merge.

> **`PATCH /api/contacts/[id]` DID NOT RECOMPUTE THE `Person`** — the only contact write that did not,
> since `DELETE` cleans up and the bulk path recomputes. So a tag added by editing one contact never
> reached the `/people` facet rail, and a follow-up set there never moved that person's next action.
> The contact saved; the surface built to find people by tag simply did not know.

> **A COMPLETED STREAM'S "NOT BUILT" LIST CAN BE STALE, AND SO CAN A BRIEF.** Recorded twice now: the
> control room reported `GET /api/sources` as unguarded when `requireAdmin()` guards all four handlers,
> and a brief told a stream to build a shelf on a field with **zero** rows in the same breath as
> telling it to skip one at 3%. Verify against the code and a query, never against the plan.

**Verified as a whole:** `tsc --noEmit` exit 0 run bare, `npm run lint` 0 errors, **1387 tests across
43 suites**, production build clean with 87 static pages, `npm audit` 0 vulnerabilities. Backfills
applied: area (126 rows), card metadata (715 rows), `connectionScore` (150 rows of drift, now 0).

**Not built, deliberately:** MCP v2 (needs per-user OAuth); company-microsite LLM extraction;
follow-up message drafting; "Near you" (plausible at 63.7% but needs an existing section cut to fit the
scroll budget); the 36 Meetup groups still capped by the page's own 30-row ceiling. **`agenda` and
`speakers` markup is UNVERIFIED** — 0 stored events carry either field, so only the absent path is
reachable without a database write.


---

### 16. What landed 2026-09-11 — restoring the Claude gateway

**Ask Pulse diagnostics (2026-12-20).** A successful chat HTTP response can contain standard
search results after the gateway rejected the request. Check the response mode and the matching
deployment's server logs. The fallback line reports the failing stage, upstream HTTP status when
available, and fixed hints for recognized failures. Never log the provider response, prompt,
account, endpoint, headers, model ID or credentials. An access denial ends that request.
The dashboard accepts a raw key or one Bearer prefix. Keep the base URL, key and model together
under the configured prefix. A successful Actions check only verifies the runner's configuration.

**Ask Pulse model selection (2026-12-20).** The previous production build timed out during a
replacement on its first live question. Set the gateway model directly to the supported Sonnet
alias in `.env.example`. A warm server remembers a model for one hour after valid filters,
scoped to the gateway URL, credential and configured model. A server restart clears that choice.
No questions or responses are cached. All gateway calls for a question share 20 seconds.
The route allows 30 seconds and the browser waits 35 seconds to include database and network time.
On success, `configured=true` means the configured model handled the request and
`reported=match` means the gateway returned the same identifier. The source distinguishes
an initial choice, a cache hit and a replacement. Check the live deployment after each change.

**Ask Pulse HTTP 400 recovery (2026-12-20).** One of 20 live questions returned a 400 and
the identical question succeeded on replay. The original diagnostic cannot identify the
upstream cause. Only retry a transient 400 or an unexplained 400 on a proven configuration,
once within the original time and quota limits. A successful retry logs `retry=400`.
The web chat sends `allowFallback: false` with Claude enabled. On `mode: "unavailable"`,
keep the draft out of conversation history and let the member choose a retry or a single
standard search. Older clients that omit the flag retain the previous fallback response.

A request to list events on a date starts across all areas and event types. A follow-up like
“only those on January 9” keeps existing filters. Verify both with an earlier area search in
the same conversation. Greetings and quick controls intentionally run locally.

Three streams that had all been waiting on a frontier model, plus two defects found while merging.

> **THE CLAUDE GATEWAY'S BASE URL MOVED, AND A NEW KEY ALONE DOES NOT FIX IT.**
> `retired beta gateway → production gateway (/v1/chat-models)`. A fresh key
> against the old host answers `unrecognized gateway key`, which reads like a bad key and is not:
> **the key and the base URL have to come from the same environment.** Check the host before
> concluding a credential is dead. NVIDIA is still dead at the account level (every model 404s
> "not found for account", including ones its own `/models` lists) and Anthropic is unset — so
> **Claude gateway is the only working tier and there is no second net.**

> **THE CLAUDE GATEWAY DELIVERS A THROTTLE AS AN HTTP 400, AND THAT SILENTLY FAKED A MEASUREMENT.** It fronts
> Bedrock through litellm and loses the 429 on the way:
> `400 {"detail":"litellm.RateLimitError: BedrockException - Too many requests…"}`. The tagger threw
> on any 400 not mentioning `temperature`, so a transient throttle was handled as permanent: no
> backoff, model chain skipped, straight to keywords. Because `pipeline.ts` calls `tagEvents()` once
> for the whole corpus, **the first throttled batch tripped the strike counter and every later batch
> fell to keywords too** — a full scrape would have quietly produced a keyword-tagged corpus with a
> correctly-configured frontier model idle.
>
> Worse, it faked the gate. `diag-retag-preview.ts` reported `Tagging: 0/13 via LLM` and
> `FIXED 0  BROKE 1`, which reads exactly like "this model is not good enough to rewrite the corpus
> with". It was comparing the keyword floor against itself. With backoff: `13/13 via LLM`,
> **FIXED 1, BROKE 0**, every control holding. `check-llm.ts` passes either way because it sends two
> tiny requests — **a green `check-llm.ts` does not mean the tagger works under load.**

> **THE `--inconsistent` vs `--all` DECISION HAS FLIPPED, as §3 predicted it would.** With
> `claude-sonnet-5` the model returns categories that are **richer or equal on 12 of 13** —
> `IndiaFOSS` gains `Conference`, and `Databricks Campus Hackathon` REGAINS the `Hackathon`
> event-type the 8B used to drop. Disagreement is now **24 of 1113 upcoming (2.2%)**, of which only
> **11** are real recall loss. But the specific win is invisible to `--inconsistent`: `droidCon India`
> and `TechSparks 2026` are stored `[Meetup]` with no tech topic, which is **self-consistent and
> wrong**, so only `--all` reaches them. Re-run `diag-retag-preview.ts` before acting; a retag
> replaces categories and merging can never undo it.

| Stream | Where | The one thing to know |
| --- | --- | --- |
| Follow-up drafting | `lib/llm/draft-followup.ts` | The note is on `Contact.note`, **not** the interaction timeline. |
| MCP v2 | `lib/mcp/auth.ts`, `lib/models/McpToken.ts` | A scoped PAT, not OAuth — argued on testability. |
| Event microsites | `lib/scrapers/adapters/microsite.ts` | Bespoke microsites **do** publish `Event` JSON-LD. GIDS and BTS for one request each. |

> **"STRUCTURED EXTRACTION FROM COMPANY SITES IS DEAD" IS TRUE OF INDEX PAGES AND FALSE OF EVENT
> MICROSITES.** The 0-of-5 measurement §4 records was taken on company marketing index pages.
> Bespoke conference sites publish schema.org `Event` JSON-LD over **plain HTTP**, because their
> organisers want Google's event rich results. Measured 2026-09-11: `developersummit.com` gives
> **GIDS 2027** and `bengalurutechsummit.com` gives **Bengaluru Tech Summit 2026 at BIEC**, one HTTP
> request each, no browser and no model. Two of the city's largest flagships were being skipped
> because one flag protected both the expensive path and the free one. The gate is now split —
> JSON-LD and platform detection always run; render + LLM stays opt-in and **ships disabled**.

> **THE CHEAP MICROSITE PATH NEEDED THE CITY GATE, and the row that proves it has no model to
> blame.** `reactindia.io` publishes clean JSON-LD and its venue is "Planet Hollywood Beach Resort"
> — **Goa**. `offCityReason` alone KEEPS it: no field says "Goa" and there is no Bengaluru evidence
> either. So a Goa conference would have walked into the public feed through the half of the feature
> with no LLM in it. Step 1 applies the same two-tier gate `universal.ts` has, plus a past-event
> filter (`rootconf.in` would otherwise report "20 events" for a page contributing zero).

> **A WATCHLIST ENTRY CAN ROT INTO A DIFFERENT WEBSITE.** `indiafoss.net` has lapsed and now serves
> ~17,000 characters of Indonesian gambling SEO. The model correctly returned `[]`, but the lesson is
> the domain, not the model: **a URL in a watchlist is an assumption with no expiry date.** IndiaFOSS
> is covered by `fossunited.ts`; the entry is gone. Re-probe a watchlist rather than trusting it.

> **PLATFORM DETECTION MUST NOT SHORT-CIRCUIT ON A PLATFORM IT CANNOT USE.** `cypherconf.com`
> resolves to Eventbrite on the strength of a **2017** ticket link in its footer — so "any platform
> hit wins" would route a page away from the only path that can read it, on a nine-year-old link.
> Short-circuit only when an adapter can take over (`sourceKind` present).

> **A REQUIRED FIELD THE PAGE LACKS IS A HALLUCINATION YOU ORDERED.** The extraction prompt demanded
> `HH:MM`, so for a page whose only claim is "7-8 OCT 2026" the model invented `2026-10-07T00:00`.
> Date-only ISO plus a `timeAssumed` flag. Strict output validation is not enough if the schema
> itself is unsatisfiable.

> **THE FOLLOW-UP NOTE IS ON `Contact.note`, NOT ON THE INTERACTION TIMELINE.**
> `attachPersonSpine()` writes its `met` interaction with `personId`/`kind`/`at`/`eventId`/
> `contactId` and **no note** — `Interaction.note` is only ever written by the person page's "Add a
> note". So drafting from the timeline alone finds nothing for the ordinary flow: scan someone, type
> what you discussed, open their page next morning. Both stores must be read. Same family as
> `Folder.eventId` being null in practice: correct code made unreachable by where the data actually
> lands. `eventTitle` needs the folder-name fallback for exactly that reason.

> **THE DRAFT FIELD ALLOWLIST IS ENFORCED BY A FUNCTION, NOT REMEMBERED AT CALL SITES.**
> `selectDraftFields()` returns only `personName`, `company`, `role`, `headline`, `eventTitle`,
> `metAt`, `notes`. This is the most privacy-sensitive call in the app — one person's private notes
> about a named third party — so a later field addition cannot silently start leaking. `DraftMaterial`
> is a `type` rather than an `interface` so selected material can be re-fed through the allowlist
> without a cast, because **a cast at a redaction boundary is what stops being checked.**

> **MCP v2 USES A SCOPED PAT, NOT OAUTH, AND THE ARGUMENT IS TESTABILITY.** The spec makes
> authorization OPTIONAL and conformance a SHOULD; conforming means being a full OAuth 2.1 AS
> (RFC 9728/8414 metadata, 7591 DCR, `/authorize`, `/token` with PKCE, refresh rotation) whose only
> failure mode is a browser redirect dance — and no dev server could be started, so none of it could
> have been exercised. **Untested OAuth in front of a private contact list is worse than tested
> bearer auth in front of it.** Cost, stated on `/mcp`: anything reading an `mcp.json` (Claude Code,
> Desktop, Cursor, VS Code) gets all 8 tools; the claude.ai connector directory drives OAuth and
> offers no header field, so it gets the public 4.

> **TOKEN REVOCATION IS A HARD DELETE — DELIBERATELY THE OPPOSITE OF SOFT-DELETE FOR EVENTS.** A
> forgotten `deletedAt` arm on an event is a stale listing; on a credential it is **a revoked token
> that still works.** Delete cannot be got wrong by omission. `expiresAt` is `required`, so "a token
> that never dies" is not a state the collection can hold. SHA-256 rather than bcrypt because a KDF
> slows *guessing* a low-entropy secret and there is no dictionary against 256 bits. The unique index
> on `tokenHash` is NOT `sparse`, and the schema says why — the option has already misled twice here.

> **BEARER + WILDCARD CORS IS SAFE, AND THE COUPLING IS THE PART TO REMEMBER.** CSRF exists because
> browsers attach **ambient** credentials automatically; a bearer header is not ambient, and this
> route reads no cookie at all, so ambient authority is structurally unreachable rather than merely
> unused. Browsers **forbid** `Allow-Origin: *` together with `Allow-Credentials: true` — so anyone
> adding the latter is forced to narrow the former, and **that combined change is exactly what would
> let the session cookie flow here.** `Vary: Authorization` beside `no-store`. Also: a `my_` prefix
> cannot express the personal/public split (`who_did_i_meet_at` breaks it) — the test asserts the two
> sets are disjoint AND exhaustive.

> **ONE THROTTLE IMPLEMENTATION: `lib/llm/throttle.ts`.** It was written three times in one day —
> the tagger's, a copy in `draft-followup.ts` (correctly refusing to reach into a file it did not
> own), and a third about to be written for microsites. `isRateLimited` is shared outright because it
> describes what Claude gateway does, not what a caller wants. The **CAP is a required parameter**, because 20s
> is right for a batch on a runner with hundreds queued behind it and wrong where a person is
> watching a spinner. `random` is injectable so jittered backoff is testable arithmetically rather
> than statistically.

> **A FUNCTION THAT ACCEPTS `now` AND IGNORES IT IS WORSE THAN ONE THAT DOES NOT ACCEPT IT.**
> `tests/reminders.test.ts` went red overnight with no code change — `Today:` became
> `Thu, 10 Sept:` when the date rolled over. `formatReminderEmail` accepted a `now` and threaded it
> carefully, then called `dayHeading(start)`, which asked `new Date()`. **Production was right by
> luck**: a reminder sends the morning of the event, so the two clocks agreed. Any caller not sharing
> that accident — a preview, a digest for another day, a backfill, a test — got the wrong word.
> `todayKeyIST`, `dayKeyOffsetIST` and `dayHeading` now take the clock as a defaulted argument. Fixed
> by making the injection real, **not** by rewriting the assertion.

**Verified as a whole:** `tsc --noEmit` exit 0 run bare, `npm run lint` 0 errors, **1596 tests across
46 suites**, production build clean with 88 static pages, `npm audit` 0 vulnerabilities.

**Not built / not verified:** the retag itself (needs a decision — see the `--all` note above);
`Event.extraction { text, model, fingerprint, extractedAt }`, so an extracted candidate's source text
is auditable — the fingerprint is in `sourceEventId` but the text is not stored; **the submissions
panel cannot EDIT**, only approve or reject, which is the strongest argument for keeping the LLM half
disabled (the OSI row would enter the feed titled "Open Source India | India's #1 Open Source Event");
`includeDecided=true` filters on `createdByUserId: {$exists: true}` so a decided *microsite*
submission appears in neither queue view. No live HTTP anywhere in this batch — `diag-api-auth.ts`
has still never run against the admin, people, MCP, digest, reminders or draft routes, and
`node scripts/start-verify.js --dev --port 3201` is the isolated way to do it (own `distDir`, so it
does not disturb a session holding port 3000).

---

### 17. What landed 2026-09-12 — the UI direction, in three phases

A design direction applied to the whole app: one committed typographic system, a nine-value palette,
hairlines instead of shadows. Phase 1 built the substrate, Phase 2 finished `/events/[id]` as the
reference surface, Phase 3 propagated it across three agent streams on disjoint file sets. The full
record — including every option **rejected** and why — is `docs/design-decisions.md`; the reference
surface's plan and self-critique are `docs/phase2-event-page.md`.

| Phase | Where | The one thing to know |
| --- | --- | --- |
| 1 — substrate | `lib/cn.ts`, `app/globals.css`, `app/components/ui.tsx` | Nine values, two faces, one merge helper. ~1,616 hex sites across 66 files. |
| 2 — reference | `app/events/[id]/**` | The primary action is a **sticky bar**; facts now precede the verdict. |
| 3 — propagation | `app/page.tsx`, `app/people/**`, `app/admin/**` + 60 more | The feed became a **day-grouped editorial list**; `EventPills.tsx` deleted outright. |

> **`app/globals.css` WAS UNLAYERED, WHICH SILENTLY BROKE EVERY UTILITY IN THE APP — and it broke the
> premise of `lib/cn.ts` at the same time.** An unlayered rule beats a layered one regardless of
> specificity or source order, and Tailwind's utilities live in `@layer utilities`. So every custom
> class here outranked every utility. Measured on real elements, before the fix:
>
> ```
> ty-meta font-semibold          ->  weight 500     the utility was DISCARDED
> ty-meta text-[var(--ink)]      ->  --ink-2        so was the colour
> rounded-full rounded-[4px]     ->  2.2e7px        the pill wins
> <h2 class="font-sans">         ->  Newsreader     the element default is unoverridable
> ```
>
> `cn()` exists so a caller's class REACHES a primitive, and its docblock states the contract as "BASE
> FIRST, CALLER LAST — a caller must be able to override". The class arrived and then lost. The helper
> was necessary and **not sufficient**, and nothing anywhere said so.
>
> Live damage on three surfaces that all read correctly in source: the feed's row clock grey and
> unbolded, "Happening now" in `--ink-2` instead of `--live`, and `/events/[id]`'s category links grey
> where the code asks for `--accent`.
>
> The `.ty-*` scale is now in `@layer components` and `h1, h2, h3` in `@layer base`. **Scoped
> deliberately** — wrapping all ~1,400 lines would re-rank ~130 rules at once, and any rule that beats
> a utility ON PURPOSE would start losing with nothing to announce it. `diag-design-tokens.ts` asserts
> composability with four override cases plus a control; the control is the important half, because
> with no utility present the step must still apply or the "fix" has broken the scale instead.

> **EVERY PROBE FAILURE IN THIS PASS WAS A CHECK THAT SILENTLY COULD NOT FAIL. None was a false
> alarm.** Six of them, and the pattern is worth more than any one:
> a contrast control reading a **live** `CSSStyleDeclaration` *after* detaching its element (every
> property `''`, so `parseFloat` gave `NaN` and it asserted nothing) · `console.log` ignoring `%-6s`
> width specifiers, so labels printed literally and every value shifted a column · a route filter using
> `startsWith('/')` when **MSYS rewrites `/tracker` to `C:/Program Files/Git/tracker`**, so the
> diagnostic checked only the home page while reporting a clean pass for surfaces it never opened · a
> `subprocess` hex classifier returning 8 where bash measured 151 · **a sticky action bar that measured
> "on screen" while the bottom nav stole its taps** — `document.elementFromPoint()` at the bar's own
> Register centre returned a NAV LINK, and only a screenshot found it, because occlusion is not a
> property of a bounding box · and an occlusion probe asking for a point BELOW THE FOLD, where
> `elementFromPoint` returns `null` — indistinguishable from "nothing is covering it".
>
> **The rule: when a measurement disagrees with an earlier one, the instrument is the first suspect,
> not the tree.** That held for a 500 on the dev server (a cached Turbopack failure, not broken CSS)
> and for 25 simultaneous diag failures (a page that had rendered nothing).

> **A TAILWIND PALETTE COLOUR IS OUTSIDE A NINE-VALUE PALETTE AS SURELY AS A HEX, AND NO `grep '#'`
> CAN SEE IT.** The token sweep reported raw hex of the palette values at 0 and was accurate as stated
> and incomplete as a claim: **73 `bg-red-50` / `hover:bg-blue-600` / `text-amber-900` utilities**
> remained across `app/`, plus `bg-black`, `border-black/5`, and an `rgba(0,0,0,0.05)` inside an inline
> `boxShadow` that no class-based sweep could reach either. Sweep both vocabularies, and check inline
> styles.

> **`--r-touch` (4px) ON TOUCHABLES, `--r-flat` (0) ON CONTAINERS — roundness now means "you can touch
> this".** Two Phase 3 agents independently hit the same blocker and neither forked a local button to
> work around it: `ui.tsx`'s `Button`/`ButtonLink`/`Chip` were `rounded-full`, so every panel row held
> two button shapes. That restraint was correct — the fix belonged in the shared primitive, and it
> landed there. `.pill` remains `9999px` for NON-interactive status pills, which is a deliberate split.

> **A COUNT IS SANS, NOT `--font-display`.** `ui.tsx`'s `Stat` set its value in `--font-display`, which
> after the rewiring resolves to **Newsreader** — so every count in the app rendered as *the city's
> content* when a count is nothing but the app speaking. The semantic rule inverted on the one element
> that is purely a number. Same trap anywhere `--font-display` is used for numerals.

> **`themeColor` IN `app/layout.tsx` IS A LITERAL AND CANNOT BE A TOKEN.** It is serialised into a
> `<meta name="theme-color">`, where a `var()` resolves to nothing — so it survived all three sweep
> rounds still holding the retired cool `#F5F5F7`, framing an installed PWA's chrome in cool grey
> around a warm page. It is the most VISIBLE colour in the app and the only one no stylesheet governs.
> Keep it in step with `--paper` by hand.

> **THE PAST STATE IS DECIDED ON THE SERVER — `hasEnded()` in `lib/format.ts`, never in a component.**
> Two reasons, and the second is the real one: `Date.now()` in a render body is impure and React's own
> lint rule refuses it; more importantly `EventActions` is HYDRATED, so the server would render with
> one clock and the browser re-render with another, and an event ending within seconds of the request
> would produce a hydration mismatch — the server saying "Register" while the client says "This event
> has ended". Note `hasEnded` grants **no grace period** where `isHappeningNow` grants three hours:
> being wrong there mislabels a badge, being wrong here offers a ticket to something that has finished.

> **A STICKY BAR MUST BE POSITIONED FROM `--bottomnav-h`, NOT FROM A MEASURED CONSTANT.**
> `MobileBottomNav` is `fixed bottom-0 z-50` and `md:hidden`, so anything else at `bottom-0` is
> invisible below 768px. The nav measures 62px in headless Chromium — and that number *contains*
> `env(safe-area-inset-bottom)`, which is 0 there and ~34px on a notched iPhone. A literal 62px would
> therefore be correct exactly where nobody is looking and 34px wrong on the device the page is
> designed for. `--bottomnav-h` restates the nav's own padding formula; both sites carry a comment
> pointing at the other, because a second definition that must agree is one that will drift.

> **THREE OF THE PHASE 3 BRIEFS WERE STALE, ONE SELF-BLOCKINGLY.** `AdminDashboard` had imported
> `Card`/`Stat`/`Banner`/`EmptyState` from `ui.tsx` since `54a80fb`, so there was nothing to
> de-duplicate; `/people`'s local `FilterRail` had already been extracted into `FacetRail.tsx` — **and
> that file was in the same brief's own do-not-touch list**, making the instruction impossible as
> written; and two agents were told to sweep palette colours from files that had none. Each checked the
> code and said so rather than inventing work. This file already records the pattern twice (§14, §15);
> it is now five times. **Verify against the code and a query, never against the plan — including when
> the plan is mine.**

**Verified as a whole:** `tsc --noEmit` exit 0 run bare, `npm run lint` 0 errors, **1688 tests across
48 suites**, production build clean at **88/88 static pages**, `npm audit` 0 vulnerabilities,
`diag-design-tokens.ts` green on `/`, `/tracker` and `/calendar`. Zero horizontal overflow at 390, 768
and 1280 on every redesigned surface. A stray `0x01` byte in `app/scan/page.tsx` (present in HEAD, a
line break mangled after an em-dash) was repaired; the tree is clean of `0x00`, `0x01` and `0x08`.

**Not done, and each stated rather than smoothed:** `app/components/Sheet.tsx` and `app/digest` still
carry rounded, shadowed surfaces (outside every agent's file set), so two surfaces disagree with the
system · `FacetRail`'s chips are still `rounded-full` beside 4px inputs · eight controls on `/people`
paint under 44px, all `ui.tsx` buttons at `sm`/`md`, where the required gap is per-layout arithmetic no
shared primitive can do for its callers · **the admin console was never seen** (`/admin` redirects a
non-admin, and signing in as an allowlisted address would upsert a `User` row) so its screenshots show
the signed-out path · **the tracker's 7-column board never rendered** because the reachable account has
zero entries, leaving its documented 2126px `scrollWidth` unverified · `agenda`/`speakers` markup is
still unverified at **0 of 277** · the 768 two-column facts/verdict band from the Phase 2 plan was not
built, the measured goal having been met without it · and the daily **digest email** (`digest.ts`, 18
hexes of purple gradient and Chakra slate) is untouched, because a gradient has no counterpart in nine
values and an email is not a route the direction scopes — an owner's decision, not a sweep's.

### 18. The mobile app (`feat/mobile-app`, 2026-09-27) — Android TWA + installable iOS PWA

Android ships as a Trusted Web Activity (Bubblewrap, `app.pulseblr.twa`, SDK 36); iOS is an
installable PWA. Release tooling lives in `scripts/android-*.ts` and `docs/android-twa.md`; the Play
checklist in `docs/play-store-submission.md`. **Where this section and an earlier one disagree, this
one is current** — in particular `public/sw.js` is **v6**, not v3/v4/v5.

> **`sw.js` v6: EVERY `/api/*` REQUEST IS NETWORK-ONLY, and there is no list.** The `PRIVATE_API`
> denylist is gone, replaced by `isApiRequest(url)`, because a denylist fails open on the route
> somebody forgets to add. The matcher follows Next's routing rather than the URL text — it decodes
> first (production retries a lookup with the decoded path, so `/%61pi/people` IS the People API),
> folds `\` and `//`, lowercases, and treats a malformed escape as API. `stash()`, the only
> `cache.put`, refuses `/api/` again at the write point. `tests/sw-policy.test.ts` EXECUTES the real
> matcher against every directory under `app/api`, so a route added later is covered automatically.

> **A ROUTE FILE MAY EXPORT ONLY HTTP METHODS AND SEGMENT CONFIG — and `tsc --noEmit` does not
> check this, `next build` does.** Three routes exported their handler factory for testing
> (`createDeleteAccountHandler`, `createIntakeHandler`, `createPushTestHandler`), and a clean `tsc`
> coexisted with a failed production build. The factories now live in
> `lib/http/delete-account-handler.ts`, `lib/contacts/intake-handler.ts` and
> `lib/notifications/push-test-handler.ts`, and each route is a one-line re-export. Pages have the
> same rule (an unused `AdminUnavailable` export was removed). **Run `next build` before calling a
> route change done.**

> **ACCOUNT DELETION NEVER WORKED UNTIL 2026-09-27.** `redactActorAuditRows` is an
> aggregation-pipeline `updateMany`, and Mongoose 9 throws unless `updatePipeline: true` is passed —
> so every deletion answered "temporarily unavailable". The suites drive a fake store and never reach
> Mongoose, which is how it shipped; it was found by running the real cascade against Atlas to clean
> up QA accounts. `tests/pipeline-updates.test.ts` scans `lib/`, `app/` and `scripts/` and fails on
> any pipeline update without the opt-in.

> **`next build` REQUIRES `PULSEBLR_SUPPORT_EMAIL`**, by design: `/privacy` and `/delete-account`
> prerender it and refuse a missing or malformed value rather than invent one (Play needs the real
> address). Set it in Vercel before deploying this branch. Locally, any valid address for the one
> process verifies the rest of the build.

> **`pruneStale()` no longer deletes events somebody references** (`lib/scrapers/prune-selection.ts`).
> It used to delete scraped events a week after they ended regardless; measured 2026-09-27, **12 of
> 16 tracker entries** already pointed at hard-deleted events. `TrackerEntry`, `Folder` and
> `Interaction` count as referrers; `ReminderLog`/`DigestLog` deliberately do not (every digest names
> the day's events, so counting them would switch pruning off). The tracker renders an entry whose
> event is gone as "no longer listed" instead of dropping it. Takes effect when merged — the cron runs
> `main`. `scripts/diag-tracker-orphans.ts` measures it.

> **Owners edit and delete their own events** (`/my-events`, `PATCH`/`DELETE /api/events/[id]`,
> `lib/events/owner-edit.ts`). An edit to an approved public event sends it back to `pending` —
> otherwise an author could swap the registration link after review. Delete is SOFT when the event is
> public or anyone else saved it or built a folder for it, else hard. The event DTO (`toEventDetail`)
> never sends `createdByUserId` — not even to the owner — nor `clusterKey`, which embeds it.
> `PLACEHOLDER_SOURCE_URL` (`lib/events/placeholder.ts`) is what a link-less manual event stores;
> `usableLink()` keeps it out of every `href` and both ICS producers.

> **Public intake (`/f/<token>`) is idempotent**: the form mints one v4 key per submission, the
> server stores it as `intake:<hash(token)>:<key>`, and a replay answers 200 with the first write.
> The prefix is what stops a stranger's key from landing on one of the owner's own contacts.

> **Calendar text is escaped per RFC 5545 value type** (`lib/calendar/ics.ts`): TEXT, URI and
> parameter values each have their own function, and "line break" means CR, LF, VT, FF, NEL, U+2028
> and U+2029 — `ical.js` splits on LF only, so it could not see the lone-CR injection. Log lines go
> through `toLogLine` (`lib/security/control-chars.ts`), which also neutralises GitHub's `::` and
> `##[` workflow commands, because the push cron prints push-service error bodies.

> **iOS status bar is `default`, not `black-translucent`.** Translucent let the page run under the
> status bar, and a dozen `fixed top-0` headers ignore `env(safe-area-inset-top)`. The zoom cap is
> gone (WCAG 1.4.4), so text inputs are forced to 16px below `md` by an UNLAYERED rule in
> `globals.css` — iOS zooms on focusing anything smaller.

**Still open:** the Android build is verified only as an UNSIGNED debug AAB — production serves stale
`main` (its icons 404), so Digital Asset Links, Play App Signing and a signed release are unexercised.
The committed debug bundle predates the notification-icon fix below and must be regenerated
(`npm run android:generate -- --local-debug`, then `npm run android:bundle:debug`; needs ~2 GB free).

> **CORRECTED 2026-09-30.** This paragraph said the notification icon was the opaque tile (true then,
> fixed now: `monochromeIconUrl` points at `/badge-96.png`, and the contract, verifier and local-debug
> rewrite all require it), that the maskable icon "may crop" (FALSE — measured, every mark pixel is
> within 33.81% of the size from centre at 512 and 34.01% at 192, inside even Bubblewrap's stricter
> 36.3% never-cropped circle; `tests/maskable-icon.test.ts` now pins it), and that offline drain runs
> only on `/scan` and `/folders` (fixed: it is app-wide for a signed-in user, once, via
> `createAutoDrain`; the banner says "uploads when you're back online" only while that is true).

### 19. What landed 2026-09-27 → 2026-09-30 — trust, correctness and the follow-up

Five rounds after §18, each closed with tsc, the full suite, lint and `next build`. Commits carry
the measurements; this is the map plus the traps.

| Area | Where | The one thing to know |
| --- | --- | --- |
| Similar events | `lib/events/related.ts` | Matched on ANY category incl. `Networking/Meetup`: 5 of 6 were comedy and board games. Now `isTechEvent` + a shared TECH topic, ranked by `connectionScore`, one per series. |
| Recurring series | `lib/events/series.ts`, `SeriesRow.tsx` | Presentation only: `comingUp` is untouched, so counts, paging and subtractions still see events. Key is title + HOST, so two hosts' "Python Meetup" stay separate. |
| Host names | `lib/events/organizer-display.ts` | 34 of 102 organisers were Meetup slugs. Display only — the stored organiser is what company attribution matches on. Only all-lowercase names are re-cased. |
| GIDS duplicate | `lib/scrapers/core/event-match.ts`, `ingestion.ts` | `devevents` is date-only (9583/9583 values at 00:00Z) AND the company JSON-LD's zoneless time was read as UTC. Near-twin merge at ingest; zoneless JSON-LD read as IST. `cleanup-near-twins.ts --apply` must run AFTER merge to `main`, or the cron re-creates the pairs. |
| Time TBA | `lib/events/time-known.ts` | Derived at render from source + midnight-UTC, no field. Every start-time printer asks first (feed, grid, calendar, event page, both ICS producers as all-day `VALUE=DATE`, reminder email/push, digest, MCP, share image) — `tests/time-known.test.ts` lists them. |
| Scanner | `lib/scan/not-a-person.ts` | A Quick Share QR carries the file-decryption key in `#key=`; it used to be saved as a contact's website. Group invites, meeting links, forms, app-store, Bharat QR and Aadhaar are refused too. |
| Legal | `app/terms`, `app/cookies`, `app/privacy` | No cookie banner: all four cookies are strictly necessary and a test pins the list against `@auth/core`. Grievance-officer name, response times and 18+ are OWNER facts — nothing was invented. |
| Accessibility | `tests/a11y-static.test.ts`, `useModalDialog.ts` | `outline-none` cannot remove the focus ring here (the global `:focus-visible` rule is unlayered and wins); the test pins that it stays unlayered. Input borders (`--rule`, 1.23:1) are an open design decision. |
| Follow-ups | `lib/notifications/followup-nudge*.ts`, `app/follow-ups/` | One push the morning after, per event, inside the shared 3-a-day push budget; the payload carries a name and a count, never a contact. Hand-made folders count. |
| Push transport | `lib/notifications/push-transport.ts`, `push-hosts.ts` | web-push read error bodies unbounded and its `timeout` reset per byte. A `%2e` in the host made `new URL` and web-push's `url.parse` disagree, reaching 169.254.169.254. Now: allowlisted push hosts, pinned lookup, 5 s/10 s deadlines, 4 KB cap, subscribe-time refusal, 10 devices per account (newest kept). |
| Route exports | `tests/route-exports.test.ts` | Four helpers exported from route/page files passed tsc and broke `next build`. The allowlist check now runs in the ordinary suite. |

> **`app/tracker/page.tsx` IMPORTS `lib/notifications/reminder-policy.ts`**, so that module must stay
> free of node-only code. That is why the push allowlist lives in `push-hosts.ts` (pure) and
> `push-transport.ts` (node:dns, node:https, web-push) re-exports it — importing the transport from
> the validator would have put node modules in the browser bundle.

> **THE TOPIC PAGES WERE A PUBLIC-CACHE LEAK.** `/topics/[slug]` had no `.select()`, so whole
> documents — including an approved submission's `createdByUserId` and the owner-namespaced
> `clusterKey` — went into a page cached for an hour and served to everyone. Now `FEED_SELECT`, and
> saved state is fetched client-side after load so the cached HTML is identical for every viewer.

> **OPEN DECISION: next-auth may sign a user out when the app regains focus offline.** Read from
> `next-auth@5.0.0-beta.32` `react.js` (`fetchData`) and `sw.js`'s offline 503: the refetch fails,
> is stored as a null session, and is not retried until reload — so `/scan` at a signal-less venue
> would show the sign-in wall. Inferred from code, NOT observed on a device; the fix belongs in the
> `SessionProvider` config or `ProtectedRouteGate` and changes session behaviour, so it was not made.

**Verified as a whole:** see the commit for the round's figures. The security scan of the whole
repository was prepared twice and did not start both times because its cost confirmation went
unanswered; it needs the owner's acknowledgement in words.

---

### 20. Card exchange and recall — 2026-10-27, `codex/hobnob-people`

The architecture owner is `docs/superpowers/specs/2026-09-09-system-architecture.md` §9; the
implementation and verification index is `docs/verification/hobnob-people/status.html`.

`User.card` keeps its revocable capability token; the base card never inherits the active event.
**Corrected 2026-10-28 after direct reference measurement on 2026-10-27:** activating a distinct
Hobnob event left the base QR/profile unchanged, while its explicit event URL kept the bio after
deactivation. An owned `Folder.cardPresentation` therefore supplies an explicitly selected event
photo URL, bio and label through `?event=<opaque publicToken>`. Invalid contexts 404; they never
silently show the base card. A private folder name is never the default
public label. `lib/cards/public-card.ts` is the single allowlist; `loadPublicCard()` is the shared
public loader. Google account images/emails are not automatic published fields. Photo URLs remain
external references; disabling a card cannot revoke a recipient's saved information or the image URL.

`Contact.cardSnapshot` is the introduction saved at capture time. The update path ignores attempts to
rewrite it. Person portraits are recomputed from encounters, never unioned with an old derived value.
The card token is not a contact identity key: rotating it must not manufacture another person.

**Stable public card identity was approved 2026-10-28.** `card.profileId` is a random public `cp_`
identifier, distinct from URL tokens and all account IDs. Atomic initialization and nested card
updates preserve it during concurrent reads/edits/rotation. `Contact.sourceProfileId` is immutable;
its `card:` key precedes channel keys. Recognised source cards never acquire a weak name alias.
Recipient-scoped Person claims include tombstones so later captures follow merges. Conflicting
strong aliases stay reviewable. Merge provenance protects original loser captures during unmerge;
never replace it with a blanket shared-key move. Canonical Person IDs group repeat counts, and an
implicit no-event folder contributes no event. The profile ID is an identifier, not a read credential:
already reviewed offline captures still sync after the sharing token is revoked.

**Two concurrency traps measured 2026-10-28:** a capture can attach after merge's first repoint, so
the loser marker needs catch-up and each capture/met write needs bounded canonical settlement.
`diag-merge-handoff.ts` reproduces both sides with process-only barriers. A new queue record must
also capture its account before awaiting HTTP/IndexedDB; reading the account only after a deferred
failure stamps A's private capture as B's. Unknown-owner saves now wait without writing and retain
their form; `diag-outbox-ownership.js` verifies the actual IndexedDB account switch. Preserve existing
legacy migration separately, and never create a new unstamped record to imitate that legacy state.

### 21. Combined Explore — 2026-10-29, feature branch

**Main-layout refinement approved 2026-10-31:** Rahul's latest screenshots request Events similar
to main while keeping this branch's Add people and My card header actions. Main at `a7182e1` is the
presentation reference: hero, real live counts, visible week-ahead/event shelves, desktop filter rail
and normal row/grid feed/pagination. The compact heading, optional Featured/week disclosure and
extra per-row action frame from the preceding cleanup are superseded. The inline People panel stays
removed; private People, typed capture, card behavior, sign-in return paths and scoped account/request
fences remain with their existing owners. Do not copy the screenshot's event counts or restore
unsupported badge-QR claims. Main is a reference, not a branch reset or merge approval. Earlier
measured warnings below remain unchanged and apply on the paths that use them; fresh checks must
verify the restored presentation.

**Presentation override approved 2026-10-31:** Rahul's annotated screenshot marks the inline People
area as 1 to remove because it is messy, and the header area immediately before My card as 2 for
Add people. Explore now follows an events-focused, full-width single-column direction. Shared People
navigation and event-scoped People links use the existing `/people` page. Header Add people starts
the existing typed scanner with the explicit folder/event or no-event choice; event-row Scan keeps
its event context and folder confirmation. New links must not lead to a removed home People anchor.
This supersedes only the older home-panel/mounted-section presentation and its routing below; the
scoped ownership, request fences, folder preparation, stable identity, privacy and replay warnings
remain load-bearing on the paths that use them. No backend, dependency, model, data deletion or
production change is introduced. Main integration still requires Rahul's later approval. The prior
measurements and results below are retained as dated evidence, not proof of the cleaned layout.
Current presentation owner: `docs/superpowers/specs/2026-10-29-people-engagement-ui-design.md`.

**Sign-in return paths, 2026-10-31:** the shared gate must retain query state, including typed
`mode=type`, scoped People `eventId` and the nested encoded feed return URL. Use `signInPathFor`
with the unchanged callback guard; a pathname-only callback drops the requested action after login.

Approved implementation: `docs/superpowers/plans/2026-10-29-combined-workspace.md`; current evidence
and review entry point: `docs/verification/combined-workspace/status.html`. Main integration is held
for Rahul's separate approval. Preview uses 137 copied public scraped tech Events and explicitly
labelled synthetic captures in the guarded test database; source accounts/People are never copied.

`PeopleWorkspace` is the single full/embedded People owner. The standalone route is a thin wrapper.
Home owns `people.eventId`; embedded query keys use the `people.` namespace and the same ordinary
API parameter names after decoding. A feed URL write must preserve that namespace, and an embedded
write must not resurrect a cleared event. Invalid event selection stays explicit, never All People.
Account/query fences hide old People/next-action results immediately. Selected-event summaries use
actual membership and only a matching encounter date; expanded history is explicitly across events.

Browsing/selection creates no folder. `for-event` GET is read-only; POST needs explicit confirmation.
Capture preparation must recheck its epoch AFTER awaiting the JSON body, not merely after response
headers. Login callbacks use the clicked event's adjusted return path, even when another event was
selected. Name collision recovery reuses only the same bound event; strict explicit preparation
does not adopt/repoint an unrelated manual folder or another event's folder. Tracker's existing
adoption remains available for an unlinked same-name folder; archived folders are not auto-restored.

Collapsed Featured content cannot subtract its events from the visible ranking. Expanded highlights
apply the existing precedence; closed highlights keep best-ranked events in the main list. Load
more is explicit so reaching the mobile People section cannot trigger repeated additions above it.
The 44px Filters target requires 102px command-bar reservation; sticky/feed offsets derive from it.

Tracker summaries now batch the canonical relationship union over visible tracked events, reuse
tombstone/migration helpers, and complete Contact or legacy reminders through the existing endpoint.
They must not revert to counting only `TrackerEntry.connections[]` or label a global People total
as the tracked-event total. Existing People `followUpDue` means outstanding scheduled reminders,
including future dates; only a clock-qualified record may be described as overdue.

`completeContactFollowUp` must settle the canonical Person after saving the Contact. The guarded
Tracker diagnostic observed RED on 2026-10-29: Done removed the capture reminder but left the
Person's `nextActionAt` and People `followUpDue` membership unchanged. Reusing `settleContactPerson`
fixes the persisted derived state and retains repeat-Done idempotency without another met interaction.

Transient development failures remain evidence, not guessed fixes. Instrumentation located a hard
navigation parse failure in `app/layout.js`: Chromium executed a 327,680-byte strict prefix of the
691,360-byte disk/fresh-HTTP file, with an identical prefix SHA-256. That identifies a truncated
development asset, not invalid event-selection data; the lower-level delivery cause is unproven.
A separate initial load plus three reloads hydrated without exceptions and matched 20 script bodies
to disk. The browser diagnostic now prewarms required page/API modules before launching Chromium;
do not call this a proven cache cause or silently count a cold-compilation timeout as a product pass.

`lib/people/recall.ts` resolves owned event/folder/note matches before list/count/facets/export query
execution. An empty context set means no matches. An empty note set still permits a name/company
match. Do not post-filter a fetched page or route around the shared resolver.

**The worker is v5.** v4 omitted `/api/people`, `/api/card` and public card HTML from its sensitive
paths. Response `no-store` alone could not help: the worker wrote successful responses explicitly.
v5 makes sensitive paths network-only, honours private/no-store on other writes, skips external photo
requests and clears older caches on activation. IndexedDB is untouched. Private reads still require
a connection; a resolved, reviewed capture can queue offline. Production-worker verification lives
in `worker-qa.json`, not a dev-server screenshot.

Two existing verification blockers were measured while implementing this branch: `load-env.ts`
split only on LF and silently skipped CRLF assignments; its actual loader now has LF/CRLF regression
coverage. An unused exported `AdminUnavailable` function in `app/admin/page.tsx` passed bare TypeScript
and failed Next's generated page export check; the unreferenced function was removed. Run the real
production build, even after a clean `tsc`.

The new fixture diagnostic refuses non-test database names and proves the API server reads a fresh
canary from that same database before sign-in or mutating API calls. A localhost URL alone is not
proof that its server uses the diagnostic's database. Test cookies and fixture state stay in OS temp
storage; `--cleanup` deletes only its exact synthetic users and recorded fixture events.
