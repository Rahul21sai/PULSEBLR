# Capture flow verification

Headless Chrome against the local isolated app. Every API request was intercepted with synthetic fixture responses; these six browser checks made no database writes and did not control the reference-site browser.

The first browser run reproduced three expected failures: New folder was unavailable with an existing owned folder at both 390px and 1280px, and the scanner retained a broken portrait. `capture-red.json` records that run. After the fixes, all six checks in `capture-qa.json` passed:

- With an existing folder, New folder opens the existing inline creation form at both widths. Rapid create taps send one folder POST. Successful creation selects the returned folder and continues typed capture; the next contact is saved into that folder.
- A published portrait URL returning 404 is removed by the shared PersonPortrait component, leaving visible name initials.
- Typed capture with zero folders and `withoutEvent=true` sends the positive flag and no fabricated `folderId` or `folderClientId`.
- A failed no-event contact POST queues locally. A browser online event sends the same `clientId` and `withoutEvent:true` through the existing IndexedDB outbox sync path.
- An event-specific QR retains its event capability through a failed lookup and Retry. The fixed local resolution URL includes the event query both times; the saved introduction retains that published event bio/label while the recipient still saves without an event. The transport URL remains verbatim and does not become a person identity or destination folder.

All checked screens had no application page errors; the creation screens had no horizontal document overflow. Screenshots use synthetic names and image responses.

Pure capture-context validation passed 44 tests after an observed failing run. The combined targeted context/parser/mapping run passed 88 tests across three suites; scoped ESLint passed. The model guard also passed seven schema-only checks and the existing contact identity diagnostic passed 15 checks without a database connection.

After the model restart, the safe `scripts/diag-no-event-capture.ts` passed **32/32 live checks** in the isolated test database. It delegated the existing database/API pairing proof before sign-in or writes. Checks covered zero-folder creation, concurrent and sequential replays, offline batches, cross-user isolation, same-name real-folder collisions, immutable general context, allowed private-note edits, and correct phase6 repeat behavior. General plus one real context did not become a repeat; two real contexts counted exactly two events and places, without General. Only its two dedicated synthetic identities were recreated; the reference-site and local-review accounts were untouched. See `no-event-api-qa.json`.

The real public component separately saved a dedicated synthetic visitor capture with Just save them. The folder-list GET alone was intercepted as empty; the actual contact POST and read-back proved server derivation of an owned general folder, one capture per rapid double tap, zero real events for that person, and an unchanged publisher contact count. See `public-no-event-qa.json` and `public-saved-without-event-390.png`.

The implicit-folder settings integration fix has three pure payload tests, observed as two failures before the fix and three passes afterwards. Its real folder-page component passed two browser checks with intercepted APIs: only editable private-note controls were offered, and Save sent only `{note}` and closed after success. Ordinary folder payloads retain their name, venue and IST date fields. See `folder-note-qa.json` and `folder-note-390.png`.

These checks establish PulseBLR behavior. They do not establish reference-site event-creation behavior, which was not controlled by this agent.
