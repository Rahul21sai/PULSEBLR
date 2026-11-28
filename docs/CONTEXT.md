# Context index — read before writing code

Four questions. **One owner each.** This file is an index, not content: it holds no decisions of its
own, so the only thing in it that can go stale is a filename.

| Question | Owner | Read it when |
| --- | --- | --- |
| **What are we building?** | [`docs/plan-and-architecture.md`](plan-and-architecture.md) — Part 1, "The idea" | Scoping a feature, or deciding whether something belongs in this product at all |
| **How should the agent work?** | [`CLAUDE.md`](../CLAUDE.md) (root) · [`AGENTS.md`](../AGENTS.md) | Always. Commands, conventions, and ~200 measured traps |
| **How should it look?** | [`docs/design-direction.md`](design-direction.md) (the rules) · [`docs/design-decisions.md`](design-decisions.md) (what was refused) · `app/globals.css` (the tokens themselves) | Touching any surface |
| **How should it connect?** | [`docs/superpowers/specs/2026-09-09-system-architecture.md`](superpowers/specs/2026-09-09-system-architecture.md) · Part 2 of `plan-and-architecture.md` | Adding a model, a route, or a dependency between contexts |

## Why there is no PRD.md, DESIGN_SYSTEM.md or ARCHITECTURE.md here

Because all three concerns already have owners, listed above. Creating them would give each concern
**two** documents, and two documents for one concern cannot stay in step — the stale one is the one
that gets read. This repo has paid for that mistake already: `/dashboard` hand-rolled a second nav
from a local `NAV_LINKS` array that had gone stale and was missing three destinations, so opening the
dashboard changed the whole chrome and dropped links the rest of the app has (`CLAUDE.md` §6).

If a concern genuinely has no owner, add the file **and add its row here**. Do not add a file that
restates one of the rows above.

## The rest of `docs/`

| Path | What it is |
| --- | --- |
| `design-decisions.md` | Every UI option tried and **rejected**, with the measurement. The rejections are the load-bearing half — a redesign is exactly when they get undone. |
| `phase2-event-page.md` | `/events/[id]` as the reference surface: its plan and its self-critique. |
| `superpowers/specs/` | Design specs, dated. `hybrid-events-people-architecture-design` is the encounter spine; `events-surface-design` is discovery and SEO. |
| Audit records | Functional audits and screening data. The 20 September functional audit is stored locally. |
| `verification/` | Screenshots taken as evidence for specific claims, not decoration. |
| Project history | The generated project history map and session exports are stored locally. |

Branch-specific docs exist outside `main`: `feat/mobile-app` adds `android-twa.md`,
`play-store-submission.md` and two `superpowers/plans/`. Check the branch before assuming a doc is
missing.

## Two rules that outrank the rest

**Read `CLAUDE.md` before changing anything.** It is ~2,150 lines because almost every paragraph is a
defect that already shipped once, with the measurement that found it. It is cheaper to read the
warning than to re-discover it — the file says so about itself, repeatedly, and it is right.

**When a decision changes, update its owner in the same commit as the code.** A context file
describing the previous version is worse than no file, because it is trusted.
