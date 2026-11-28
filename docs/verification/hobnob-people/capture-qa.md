# Capture verification — 27 October 2026

Actual headless Chrome against the isolated Next development server at port 3207. The browser intercepted every API request with fixture responses: these checks made no database writes. QR input used generated PNGs through the existing file-input/production decoder path. A physical camera was not used.

- At 390px and 1280px all eight folders were reachable by scrolling and clicking. Long names wrapped; the document had no horizontal overflow.
- An empty successful list offered inline creation and continued to typed review after the existing folder helper returned a folder.
- A failed folder GET showed a retry rather than claiming there were no folders; retry restored the full list.
- Rapid double taps sent one contact POST per attempt. Simulated network failure plus unavailable device storage retained the draft; retry reused the same `clientId` and `scannedAt`.
- A real PulseBLR QR PNG resolved through only `/api/card/<token>`. A failed lookup could retry into published-field review. The saved fixture retained the original URL in `rawPayload`, kept the published website separately and included the presentation snapshot.
- A disabled/rotated-card 404 offered no resolved-card Save. Deliberate typed fallback kept the decoded URL without inventing a website or presentation snapshot.
- Offline resolution made no card API request and offered no Save; reconnect and retry loaded the card.
- Closing a slow card lookup, then typing another person, preserved the new draft after the old lookup completed. This last scenario passed in a separate run after an earlier dev load stalled before hydration. No application page error was observed.

The pure URL/mapping suites were written against failing stubs, then passed (37 checks after adding the empty-credentials regression). The final wider targeted parser/real-decoder run passed 189 checks across four suites. Targeted ESLint exited 0. Central TypeScript/build/full-suite verification belongs to the integrating agent.

Public-page `SaveToFolder` rendering, real persistence, cross-user identity and production service-worker behaviour require the disposable server fixture and central checks; the intercepted scanner run does not establish those outcomes.
