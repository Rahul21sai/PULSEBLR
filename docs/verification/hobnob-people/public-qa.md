# Public exchange and People verification — 27 October 2026

Headless Chrome against the isolated development server and disposable `pulseblr_hobnob_20261027` fixture. Session cookies remained in the ignored temporary fixture file and were not copied into this report. The deliberately synthetic image host was intercepted with a local fixture image.

Eight browser scenarios passed, with no remaining functional finding:

- Actual People at 390px and 1280px displayed My card, Add person and Scan. Each measured **44px high** after the integrating agent corrected the initial 40px height. The final compact header occupied **two rows at 390px and one at 1280px**; Select and Folders also measured 44px high. Folder and linked-event selections received successful real API responses; typed capture returned to the preserved People filters. No horizontal document overflow occurred.
- Owner settings displayed the existing base editor and the active event presentation preview. The full-screen card showed the published event label and bio with the existing stable QR. These checks made **zero owner API mutations**; publication, active presentation and token remained unchanged.
- The signed-in public page exposed the complete owned-folder list. Scrolling to the eighth folder and rapidly double-clicking Save issued **one contact POST**. A real read-back found exactly one matching `clientId` in that visitor's folder. The hidden phone was absent, the published presentation snapshot was retained, and Show them my code returned to the selected folder.
- A simulated folder-fetch failure on the actual public component showed Retry rather than an empty-list claim. Retry restored the full list at desktop width.
- A simulated empty-folder/create response continued the pending card save automatically. This scenario did not create a database folder or contact.
- A simulated failed contact POST produced the explicit **Queued on this device** outcome and retained the exchange action.
- After mounting the existing outbox auto-drain on the public exchange component, a failed POST queued a capture and a subsequent browser `online` event issued `/api/contacts/sync` with its visitor folder in the payload. The sync response was deliberately 503: this proves that reconnect starts the existing retry path, without claiming a completed upload. This additional listener scenario made no database writes.
- A signed-out visitor retained the anonymous VCF download. The VCF omitted the unpublished phone; signed-in folder-save controls were absent.

The only database write in this browser pass was the explicitly authorized disposable visitor capture. Its identifier is recorded in `public-qa.json` for cleanup. Other persistence, identity and production service-worker claims belong to the separate live diagnostics and worker checks.

An earlier run reached the scanner before a cold development folder API completed and displayed the intended folder-load error. Warming that API before the final pass resolved the verification timing issue. The final pass had no application page errors.

The initial mobile action group occupied three rows. The integrating agent applied smaller button widths while retaining the 44px height; the final browser pass measured two rows and rechecked preserved return links at both widths. Product files remained frozen after the public auto-drain lifecycle change.

Evidence: `people-live-*.png`, `people-live-filtered-*.png`, `settings-owner-*.png`, `card-owner-live-390.png`, `public-save-*.png`, `public-anonymous-live-390.png`, and `public-qa.json`.
