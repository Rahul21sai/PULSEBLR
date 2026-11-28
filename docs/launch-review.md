# PulseBLR branch review

Reviewed 20 remote branches on 28 November 2026. The integration starts with the Events and People branch at `2558a6d` and includes the Android branch at `7cdad6f`. Both descend from `main` at `2174d73`.

| Branches | Decision |
| --- | --- |
| `codex/hobnob-people-review` | Keep the Events layout with Add people and My card, event-specific introductions, and recipient-owned saved contacts. |
| `feat/mobile-app` | Integrate the API 36 Android wrapper, offline capture replay, account deletion, calendar time precision, grouped recurring events, and store tooling. |
| `feat/spatial-redesign-and-tech-precision` | Adapt its sales-event filter for engineering discovery. Keep its experimental WebGL network view out of the release. The current People workspace already provides cross-event recall. |
| `main`, `develop-rahul` | The common baseline already contains the event feed, design system, private tracker, and documented architecture. |
| `feat/city-wide-event-coverage`, `release/pulseblr-v1` | Same tip at `4026826`. City-wide discovery, event details and calendar work are already included. |
| `feat/district-source-and-tech-precision` | District source and earlier precision work are already in the baseline. |
| `Back-of-V1`, `release/v1-live-2026-08-24` | Same tip at `5be66f4`. The admin editing and source management work is already included. |
| `claude/dazzling-wescoff-f3063c`, `claude/jolly-torvalds-c89f04` | Earlier tagging-provider circuit breaker and off-city diagnostics are already included. |
| `claude/upbeat-clarke-8b9de6`, `claude/xenodochial-poincare-866ac0` | Earlier cleanup and tracker validation work are already included. |
| `backup/main-before-reconcile-2026-08-24`, `backup/main-before-scan-2026-08-24` | Ancestors with feed ranking and event-import fixes. |
| `backup/breaker-work-2026-08-24`, `backup/session-work-2026-08-24`, `backup/peer-adapter-diffs-2026-08-24` | Historical working snapshots of tagging, capture and source adapters. Use the subsequently integrated implementations. |
| `master` | Early common ancestor with the original event tagging and provider integration. |

## Checking duplicate events

The November audit read all five pages of the anonymous events API and reviewed 464 distinct record IDs. Seven pairs met the candidate criteria. Examples included CEDAT and QS Discover & Connect, whose source titles differed in their HTML encoding, and Indian Youth Parliament, whose AllEvents ID survived a change of URL slug. GIDS had a date disagreement. A candidate is an invitation to check the original listing. The audit leaves all stored events, saved contacts and tracker entries intact.

```bash
# Published, anonymously visible listings
npx tsx scripts/diag-event-duplicates.ts --public-feed

# Active public and legacy scraped rows using a read-only MongoDB connection
npx tsx scripts/diag-event-duplicates.ts
```

The read-only event audit in GitHub Actions reports counts for the active scraped collection on release branches when matching logic changes. It uses `MONGODB_READ_ONLY_URI` when configured, otherwise the existing scraper connection. The audit uses a native driver query and emits no event documents in its action log.

## Release gates

1. Review the web build on a branch preview. Test opening a card, saving a contact, and signing back in to the same account on a phone.
2. After deploying to the permanent web origin, verify the release identity, account deletion and privacy pages. Match the Android app-signing certificate to that origin through Digital Asset Links.
3. Generate the signed release AAB, install it from a Play test track, and verify card sharing, camera permissions and account deletion there. The repository includes separate [Android build instructions](android-twa.md) and a [Play submission checklist](play-store-submission.md).
4. The scrape is scheduled at 06:17 IST and the email digest at 08:00 IST on the default branch. GitHub may queue either run later. Use the digest workflow's dry run to check eligible subscribers before sending.

Google Play requires new phone apps to target Android 16 (API 36) or higher. For personal developer accounts created after 13 November 2023, production access also requires a closed test with at least 12 testers continuously opted in for 14 days. [Target API levels](https://support.google.com/googleplay/android-developer/answer/11926878) · [Testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465)
