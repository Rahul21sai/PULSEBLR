<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- Everything below is hand-written and survives regeneration: next dev replaces only the
     block between the two markers above (generate-agent-files.js:149-155, verified). -->

# PulseBLR — agent instructions

Read this whole file. It is short on purpose; the depth is in `CLAUDE.md`.

## Before you start

1. **`docs/CONTEXT.md`** — the index. Four questions, one owner each.
2. **`CLAUDE.md`** — ~2,150 lines of measured traps. Not optional, and not skimmable for the section
   you are touching only: the cross-cutting warnings near the top govern almost every change.
3. The owner for whatever you are about to touch, per `docs/CONTEXT.md`.

Name the files you read in your first response, so it is visible which context the work rests on.

## What this product is

Surface Bengaluru **software and hardware engineering** events worth attending **to make professional
connections**, and track who you met. Next.js 16 App Router · TypeScript · MongoDB/Mongoose ·
NextAuth v5 (JWT) · Tailwind · PWA. Scraping and LLM tagging run as scripts on GitHub Actions, never
as serverless routes.

The public feed is `techOnly` **unconditionally**. ~26% of the corpus is tech; the rest is scraped
deliberately (one broad pass is cheaper than many narrow ones) and filtered out at read time.

## Commands

```bash
npm run dev          # dev server, localhost:3000
npm run build        # production build — run this before calling a route change done
npm run lint         # eslint, flat config
npm test             # vitest; pure functions only
npm run scrape       # full pipeline → MongoDB (~5-10 min, ~700 upstream requests)
npm run send-digest  # generate + email the daily digest
```

Anything with a database or a server behind it is verified by the read-only `scripts/diag-*.ts`
family, not by unit tests. Run the relevant one instead of writing a slow, flaky copy of it.

## General rules

- **TypeScript throughout.** `tsc --noEmit` passing is necessary and not sufficient — a route file
  may export only HTTP methods and segment config, and only `next build` catches a violation.
- **Reuse before creating.** Check for an existing component, helper or diag script first. Nearly
  every "new" need here already has an owner.
- **One definition per concept.** If you find yourself writing a second function that answers a
  question something else already answers, stop — that is how this codebase's worst bugs happened
  (two definitions of "tech", two calendars for one grid, two copies of the nav).
- **Derived data is recomputed, never unioned.** `companies`, `isTechEvent`, `connectionScore` and
  `clusterKey` are all recomputable from the document. Editorial fields (`spotlightAt`) are not —
  a human chose those, so nothing may recompute or clear them.
- **Guard first, validate second, in every route.** The 401/403 must precede body parsing, or an
  anonymous caller gets a 400 and learns their payload was judged. `scripts/diag-api-auth.ts`
  asserts this for every mutating route.
- **Everything user-owned is scoped by `userId`.** No exceptions, including id-addressable reads —
  a Mongo ObjectId is not a secret.
- **Absence is a load-bearing state.** ~1,500 documents predate `createdByUserId` and `visibility`.
  Every visibility filter needs its explicit `{ $exists: false }` arm; omitting it does not narrow
  the feed, it empties it for everyone.
- **Never edit `lib/llm/tagger.ts` through a shell heredoc.** It rewrote all 70 `\b` word boundaries
  as literal backspace bytes once, silently killing the keyword fallback. Use Write/Edit.
- **Restart the dev server after adding a field to an existing Mongoose model,** or the write is
  silently dropped while the in-memory document shows the value.

## Design

Follow `docs/design-direction.md`. Four rules carry the look and breaking any one reads as generic:
tracking is a function of size; elevation is a ring **plus** a lift, never one blur; hairlines are
alpha, not solid grey; one accent, rationed — `--blue` means "you can act on this" and is never
decoration. Interactive surfaces **press**, they do not lift — most of this app is used on a phone.

Never invent copy, a metric, or a testimonial. If a number is shown, it must come from the data.

## Security

- Secrets in env vars only. `ADMIN_EMAILS` unset means every admin route returns 503 — it fails
  closed, by design.
- Any URL the caller supplies goes through `lib/security/safe-fetch.ts`. Every **resolved** address
  is checked, and redirects are followed manually so each hop is re-validated.
- Validate request bodies **before** `connectDB()` and never return `err.message` to a client — it
  leaks the model name and schema path.
- Never set `DEV_LOGIN` on a deployed environment.

## Boundaries — ask before doing these

- Changing the architecture, or adding a dependency. Both are answerable from
  `docs/superpowers/specs/2026-09-09-system-architecture.md`, including what it deliberately does
  **not** build.
- Deleting data. The `scripts/cleanup-*.ts` family is dry-run by default and needs `--apply` for a
  reason; a hand-entered event is the user's, not a maintenance script's.
- Pushing to `origin`. Commit locally as much as you like — `origin/main` is what Vercel deploys.
- Rewriting a `CLAUDE.md` warning to be shorter. Those paragraphs are long because the short version
  got ignored. Correct them when they are wrong; state the measurement and the date when you do.

If two context files disagree, or a decision this task needs is absent, **ask** rather than picking
one quietly.
