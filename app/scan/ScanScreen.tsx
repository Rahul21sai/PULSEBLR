'use client';

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QrScanner from '../components/scan/QrScanner';
import PrintedCardCapture from '../components/scan/PrintedCardCapture';
import ExchangeCardsButton from '../components/people/ExchangeCardsButton';
import Sheet from '../components/Sheet';
import ContactFields, { useTagVocabulary, type ContactDraft } from '../components/scan/ContactFields';
import FolderPicker, { useFolderChoices } from '../components/scan/FolderPicker';
import PersonPortrait from '../components/people/PersonPortrait';
import { Banner, Button, ButtonLink, Skeleton } from '../components/ui';
import { parseScanPayload } from '@/lib/scan/parse-payload';
import { cardResolutionPath, parsePulseblrCardUrl, parsePulseblrExchangePath, type PulseblrCardRef } from '@/lib/scan/pulseblr-card';
import { publicCardToContactFields } from '@/lib/cards/to-contact';
import { dayKeyIST } from '@/lib/format';
import { safeCallbackUrl } from '@/lib/auth-callback-url';
import { capturedViaFor, type ParsedPerson, type ParsedScan } from '@/lib/scan/types';
import {
  drain,
  newClientId,
  pendingSummary,
  saveContact,
  startAutoDrain,
  subscribe,
  type PendingSummary,
} from '@/lib/scan/outbox';
import type { PublicCardDTO } from '@/lib/contacts/types';
import { GENERAL_FOLDER_NAME } from '@/lib/contacts/capture-context';

/**
 * The scanner.
 *
 * THE FLOW, and why it is not "scan → jump straight to LinkedIn": a browser blocks opening a
 * new tab from a camera callback, because that is not a user gesture. Navigating the current
 * tab would work but leaves the app mid-scan, loses the moment when you can still get their
 * phone number, and means hitting back before the next person. So: save instantly, then show a
 * card whose primary action is a REAL TAP on "Connect on LinkedIn" — which reliably hands the
 * URL to the native app via universal links.
 *
 * Rendered with no app chrome (`AppShell bare`): the nav is a near-opaque `--surface` and looks wrong over
 * a viewfinder, and this is the app's only dark surface.
 */
type CaptureMode = 'qr' | 'type' | 'photo';

/**
 * What the capture sheet is currently holding.
 *
 * ONE UNION RATHER THAN A SECOND `manualOpen` BOOLEAN. Two independent pieces of state describing
 * one sheet is how a screen ends up able to be in both states at once — and the two branches
 * genuinely differ in what they store: a QR capture has a `rawPayload` to keep verbatim and a
 * `capturedVia` derived from the payload FORMAT, while a typed one has neither and is `'manual'`.
 * A typed fallback from an unresolved card keeps that decoded URL without claiming its profile
 * was loaded. A fresh typed entry still carries no raw payload.
 */
type CaptureBase = { clientId: string; scannedAt: string };
type CardCapture = CaptureBase & PulseblrCardRef & { via: 'card'; raw: string } & (
  | { state: 'loading' }
  | { state: 'ready'; card: PublicCardDTO }
  | { state: 'error'; message: string }
);
type Capture = CaptureBase & (
  | { via: 'qr'; parsed: ParsedScan }
  | { via: 'manual'; raw?: string }
  | CardCapture
);

/**
 * The switcher, in the order the plan specifies: `[ Scan QR ] [ Type it ] [ Card photo ]`.
 *
 * QR stays FIRST and stays the default even though it is the less common case, because it is the
 * only one that is instant and cannot be mistyped. "Type it" sits in the middle where a thumb
 * lands, since it is the one reached for when the fast path fails.
 */
const MODES: ReadonlyArray<{ id: CaptureMode; label: string; icon: string }> = [
  { id: 'qr', label: 'Scan QR', icon: 'qr_code_scanner' },
  { id: 'type', label: 'Type it', icon: 'keyboard' },
  { id: 'photo', label: 'Card photo', icon: 'photo_camera' },
];
const WITHOUT_EVENT = 'without-event';

export default function ScanScreen({ trustedOrigin }: { trustedOrigin: string }) {
  const { data: session } = useSession();
  return <ScannerForAccount key={session?.user?.id ?? 'guest'} trustedOrigin={trustedOrigin} />;
}

function reviewDraft(person: ParsedPerson): ContactDraft {
  const { name, nameIsGuess, headline, company, role, linkedin, phone, email, x, github, website, note } = person;
  return { name: name ?? '', nameIsGuess, headline, company, role, linkedin, phone, email, x, github, website, note, followUpAt: null };
}

function ScannerForAccount({ trustedOrigin }: { trustedOrigin: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const folderParam = searchParams.get('folderId') ?? searchParams.get('folder');
  const initialMode = searchParams.get('mode') === 'type' ? 'type' : 'qr';
  const returnTo = searchParams.has('returnTo') ? safeCallbackUrl(searchParams.get('returnTo')) : null;

  const choices = useFolderChoices();
  const folders = useMemo(() => choices.folders.filter(item => !item.implicit), [choices.folders]);
  const [folderId, setFolderId] = useState<string | null>(searchParams.get('withoutEvent') === 'true' ? WITHOUT_EVENT : folderParam);
  const withoutEvent = folderId === WITHOUT_EVENT;
  const [choosingFolder, setChoosingFolder] = useState(false);
  const [mode, setMode] = useState<CaptureMode>(initialMode);
  const scanReturnPath = useMemo(() => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete('folder');
    if (withoutEvent) { params.set('withoutEvent', 'true'); params.delete('folderId'); }
    else { params.delete('withoutEvent'); if (folderId) params.set('folderId', folderId); }
    if (mode === 'type') params.set('mode', 'type');
    else params.delete('mode');
    return `/scan${params.size ? `?${params}` : ''}`;
  }, [searchParams, folderId, withoutEvent, mode]);
  const [capture, setCapture] = useState<Capture | null>(null);
  const [draft, setDraft] = useState<ContactDraft>({ name: '' });
  const [showAllFields, setShowAllFields] = useState(false);
  const [savedScan, setSavedScan] = useState<{ name: string; folderName?: string; eventId?: string } | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const [pending, setPending] = useState<PendingSummary>({
    waiting: 0,
    blocked: 0,
    otherAccount: 0,
    waitingFolders: 0,
    total: 0,
    authExpired: false,
  });
  const [toast, setToast] = useState<string | null>(null);
  /**
   * A failure that happens WHILE THE CAPTURE SHEET IS OPEN, reported inside the sheet.
   *
   * WHY THIS IS SEPARATE FROM `toast`. `Sheet` is `z-[70]` and the toast is `z-20`, both in the
   * scan screen's stacking context (its root is `fixed` with `z-index: auto`, so it creates none).
   * So every message raised without closing the sheet rendered BEHIND the sheet's own backdrop —
   * and those are exactly the two messages that matter: "add a name first", and the `lost` outcome
   * where the record is genuinely gone and the sheet is deliberately kept open so the details can
   * be re-entered. A failed capture therefore showed NOTHING while the user was standing in front
   * of the person they had just scanned.
   *
   * The z-index of the toast is raised too (see below), because `syncNow` and the duplicate-code
   * notice can fire while the folder picker is open. But a message about the form belongs ON the
   * form rather than floating over it: it survives while the user fixes the field, and a screen
   * reader meets it inside the dialog it applies to instead of in a region outside the modal.
   */
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // One fetch for the page; the capture sheet is remounted per person.
  const tagVocabulary = useTagVocabulary();

  /**
   * The payload just saved, and when.
   *
   * WHY THIS EXISTS — found by pointing the scanner at a real LinkedIn QR: after "Save & scan
   * next" the camera is still aimed at the SAME code, so the loop re-detects it within ~100 ms and
   * re-opens the capture card. One more tap and the same person is in the folder twice.
   *
   * `clientId` idempotency cannot help: each capture legitimately mints a new one, so the server
   * sees two genuinely distinct writes. The fix has to be here, where "the same code, still in
   * frame" is knowable.
   */
  const lastSavedRef = useRef<{ raw: string; at: number } | null>(null);
  const captureBusyRef = useRef(false);
  const saveLockRef = useRef(false);
  const resolutionRef = useRef<AbortController | null>(null);
  const generationRef = useRef(0);
  const initialTypeOpenedRef = useRef(false);

  const folder = useMemo(() => folders.find(f => f._id === folderId) ?? null, [folders, folderId]);

  /* ── Folders ────────────────────────────────────────────────────────── */
  useEffect(() => {
    if (choices.loading || choices.error || !folders.length) return;
    const timer = setTimeout(() => {
      setFolderId(current => {
        // A supplied folder may be archived, deleted or owned by another account.
        // Keep that selection unresolved until the person chooses a new destination.
        if (current) return current;
        const today = dayKeyIST(new Date());
        return (folders.find(item => item.eventDate && dayKeyIST(item.eventDate) === today) ?? folders[0])._id;
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [folders, choices.loading, choices.error]);

  useEffect(() => () => { generationRef.current += 1; resolutionRef.current?.abort(); }, []);

  const closeCapture = useCallback(() => {
    if (saveLockRef.current) return;
    generationRef.current += 1;
    resolutionRef.current?.abort();
    captureBusyRef.current = false;
    setCapture(null);
    setDraft({ name: '' });
    setSheetError(null);
  }, []);

  const resolveCard = useCallback(async (raw: string, ref: PulseblrCardRef, base: CaptureBase) => {
    resolutionRef.current?.abort();
    const controller = new AbortController();
    resolutionRef.current = controller;
    const generation = ++generationRef.current;
    captureBusyRef.current = true;
    setCapture({ via: 'card', raw, ...ref, ...base, state: 'loading' });
    setDraft({ name: '' });
    setSheetError(null);
    try {
      if (!navigator.onLine) throw new Error('offline');
      const response = await fetch(cardResolutionPath(ref), {
        cache: 'no-store', redirect: 'error',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
      });
      if (response.status === 404) throw new Error('unavailable');
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!data?.card || typeof data.card.displayName !== 'string') throw new Error();
      const fields = publicCardToContactFields(data.card);
      if (controller.signal.aborted || generation !== generationRef.current) return;
      setCapture({ via: 'card', raw, ...ref, ...base, state: 'ready', card: data.card });
      setDraft({ ...fields, followUpAt: null });
      setShowAllFields(true);
    } catch (error) {
      if (controller.signal.aborted || generation !== generationRef.current) return;
      const reason = error instanceof Error ? error.message : '';
      setCapture({ via: 'card', raw, ...ref, ...base, state: 'error', message:
        reason === 'offline' || !navigator.onLine
          ? 'This card needs a connection to load. Reconnect and retry, or type their details instead.'
          : reason === 'unavailable'
            ? 'This card is unavailable. It may have been disabled or replaced. Ask for a fresh code, or type their details.'
            : 'Could not load this card. Check your connection and retry, or type their details instead.',
      });
    }
  }, []);

  useEffect(() => {
    const refresh = () => void pendingSummary().then(setPending);
    refresh();
    const unsubscribe = subscribe(refresh);
    const stopAutoDrain = startAutoDrain();
    return () => {
      unsubscribe();
      stopAutoDrain();
    };
  }, []);

  /* ── A code was decoded ─────────────────────────────────────────────── */
  const onDetect = useCallback(
    (raw: string) => {
      // Ignore a repeat of whatever we are already looking at: the loop runs at 10 fps and the
      // same code stays in frame while you read the card.
      if (captureBusyRef.current || saveLockRef.current) return;

      /**
       * And ignore the code we just saved, for as long as it is plausibly still in frame.
       *
       * Without this, saving somebody and lowering the phone re-opens their card immediately, and
       * the obvious next tap files them twice. Ten seconds is long enough to move to the next
       * person and short enough that meeting the same person twice in one event still works.
       */
      const justSaved = lastSavedRef.current;
      if (justSaved && justSaved.raw === raw && Date.now() - justSaved.at < 10_000) {
        setToast('Already saved — point at the next person.');
        setTimeout(() => setToast(null), 1800);
        return;
      }

      const exchangePath = parsePulseblrExchangePath(raw, trustedOrigin) ?? parsePulseblrExchangePath(raw, window.location.origin);
      if (exchangePath) {
        captureBusyRef.current = true;
        router.push(exchangePath);
        return;
      }
      const card = parsePulseblrCardUrl(raw, trustedOrigin) ?? parsePulseblrCardUrl(raw, window.location.origin);
      if (card) {
        void resolveCard(raw, card, { clientId: newClientId(), scannedAt: new Date().toISOString() });
        return;
      }
      const parsed = parseScanPayload(raw);

      if (!parsed.isPerson) {
        // Recognised, and definitely not a contact — a ticket, a Wi-Fi code, a UPI code. Say so
        // rather than saving rubbish, and keep scanning.
        const reason = parsed.reason ?? 'That is not a contact code.';
        setToast(reason);
        setTimeout(() => setToast(null), reason.length > 60 ? 5500 : 3500);
        navigator.vibrate?.([20, 60, 20]);
        return;
      }

      captureBusyRef.current = true;
      setCapture({ via: 'qr', parsed, clientId: newClientId(), scannedAt: new Date().toISOString() });
      // A new person, so any verdict about the last one is stale.
      setSheetError(null);
      setShowAllFields(!parsed.person.linkedinSlug);
      setDraft(reviewDraft(parsed.person));
    },
    [resolveCard, trustedOrigin, router]
  );

  /**
   * Open an empty capture sheet for a typed entry.
   *
   * `showAllFields` starts CLOSED even though nothing is prefilled, which looks backwards and is
   * not. The extra fields are LinkedIn, headline, X, GitHub, email and website — none of which you
   * get by talking to somebody for thirty seconds. What you actually get is a name, where they
   * work, and one sentence about why they matter, and those are the four fields already visible.
   * Showing eleven inputs instead would make the fast path look slow. "More fields" is one tap away.
   */
  const startTyping = useCallback(() => {
    if (saveLockRef.current) return;
    generationRef.current += 1;
    resolutionRef.current?.abort();
    captureBusyRef.current = true;
    setCapture({ via: 'manual', clientId: newClientId(), scannedAt: new Date().toISOString() });
    setSheetError(null);
    setShowAllFields(false);
    setDraft({ name: '', followUpAt: null });
  }, []);

  useEffect(() => {
    if (initialMode !== 'type' || mode !== 'type' || (!folder && !withoutEvent) || initialTypeOpenedRef.current) return;
    const timer = setTimeout(() => {
      initialTypeOpenedRef.current = true;
      startTyping();
    }, 0);
    return () => clearTimeout(timer);
  }, [initialMode, mode, folder, withoutEvent, startTyping]);

  function selectMode(next: CaptureMode) {
    setMode(next);
    if (next === 'type' && (folder || withoutEvent)) {
      initialTypeOpenedRef.current = true;
      startTyping();
    }
  }

  const chooseWithoutEvent = () => {
    setFolderId(WITHOUT_EVENT);
    setChoosingFolder(false);
    if (mode === 'type') { initialTypeOpenedRef.current = true; startTyping(); }
  };

  /* ── Save ───────────────────────────────────────────────────────────── */
  const save = useCallback(
    async (after: 'next' | 'close' | 'review') => {
      const destination = withoutEvent ? { withoutEvent: true } : folder ? { folderId: folder._id } : null;
      if (!capture || !destination || saveLockRef.current || (capture.via === 'card' && capture.state !== 'ready')) return;
      if (!draft.name.trim()) {
        // In the sheet, not in a toast: the sheet is still open, so a toast is behind its backdrop,
        // and the message is about a field the user is looking at. The wording differs by mode
        // because the reason differs — a QR genuinely did not carry a name, whereas a typed entry
        // is simply not finished.
        setSheetError(
          capture.via === 'qr'
            ? 'Add a name first — the code does not carry one.'
            : 'Add a name first. Anything else can wait.'
        );
        return;
      }

      setSheetError(null);
      saveLockRef.current = true;
      setSaving(true);
      /**
       * ONE RECORD SHAPE FOR BOTH MODES, and the two differences are exactly the two the union
       * encodes: a fresh typed entry is `capturedVia: 'manual'` and carries NO `rawPayload`.
       * Typing after an unresolved card preserves its URL as `qr-url`, without a card snapshot.
       *
       * `rawPayload` is omitted rather than set to `''`. The field's contract (see
       * `lib/scan/types.ts` and `parseScanPayload`) is "the literal decoded string, kept verbatim
       * so a format we do not understand today can be re-parsed tomorrow". An empty string would
       * assert that a code was scanned and decoded to nothing, which is a different and false
       * claim; absent correctly says no code was involved.
       */
      const record = {
        ...(capture.via === 'card' && capture.state === 'ready' ? publicCardToContactFields(capture.card) : {}),
        ...draft,
        name: draft.name.trim(),
        clientId: capture.clientId,
        ...destination,
        capturedVia: capture.via === 'qr' ? capturedViaFor(capture.parsed.kind) : capture.via === 'card' || capture.raw ? ('qr-url' as const) : ('manual' as const),
        ...(capture.via === 'qr' ? { rawPayload: capture.parsed.raw } : capture.raw ? { rawPayload: capture.raw } : {}),
        scannedAt: capture.scannedAt,
      };
      // `nameIsGuess` is a UI concern only and is not part of the stored record.
      delete (record as Record<string, unknown>).nameIsGuess;

      /**
       * THE IMPORTANT PATH, and it is `saveContact`'s job now rather than this component's.
       *
       * A failed POST does not lose the person — that has always been true and still is. What
       * changed is that a failure is no longer reported as if it were always the network: this
       * screen used to say "Saved <name> on this device" for a 404 whose folder had been
       * deleted, which is a promise the queue could not keep. See `lib/scan/failure.ts`.
       */
      // try/finally so `setSaving(false)` cannot be skipped. `saveContact` is written not to
      // throw, but the Save button freezing on "Saving…" with the person standing in front of you
      // is bad enough that it should not depend on that promise holding.
      let result: Awaited<ReturnType<typeof saveContact>>;
      try {
        result = await saveContact(record);
      } catch {
        setSheetError('Could not confirm this save. Your details are still here; try again.');
        return;
      } finally {
        saveLockRef.current = false;
        setSaving(false);
      }

      const blocked = result.outcome !== 'saved' && result.outcome !== 'queued';
      setToast(
        result.outcome === 'saved'
          ? `Saved ${record.name}`
          : result.outcome === 'queued'
            ? `Saved ${record.name} on this device`
            : result.outcome === 'lost'
              ? // The one outcome where the record is genuinely gone. Say so plainly rather than
                // implying it is queued.
                `NOT SAVED — ${result.reason}`
              : `Kept ${record.name} on this device — ${result.reason}`
      );

      if (result.outcome === 'lost') {
        // Keep the capture card open with the typed fields intact, so the details can be
        // re-entered or written down. Everything below unwinds the card.
        //
        // And say so INSIDE the card. The toast set above is now above the sheet too, but this is
        // the one outcome where the record is genuinely gone and the user has to act on the words:
        // it must not time out, and it must sit next to the fields it is asking them to preserve.
        setSheetError(`NOT SAVED — ${result.reason}`);
        setToast(null);
        return;
      }

      // Remember what was saved so the loop does not immediately re-offer the same code. Only
      // meaningful for a QR capture — there is no code in frame to re-detect after a typed entry,
      // and stamping the ref with an empty payload would suppress a genuine scan of a blank-ish
      // code for ten seconds.
      const raw = capture.via === 'qr' ? capture.parsed.raw : capture.raw;
      if (raw) lastSavedRef.current = { raw, at: Date.now() };

      setRecent(current => [record.name, ...current].slice(0, 3));
      // A problem needs longer on screen than a success does — you are standing in front of
      // the person you just scanned, and 2.5 seconds is not enough to read and act on it.
      setTimeout(() => setToast(null), blocked ? 6000 : 2500);
      setCapture(null);
      captureBusyRef.current = false;
      setDraft({ name: '' });

      /**
       * "Save & add next" in TYPED mode reopens an empty sheet immediately.
       *
       * In QR mode closing the sheet is the right move because the viewfinder behind it is the next
       * step. In typed mode there is nothing behind it — closing to a panel with an "Add someone"
       * button would cost a tap per person for no reason, and a queue of people waiting to be
       * recorded is exactly when taps matter.
       */
      if (after === 'review' && result.outcome === 'saved') {
        setToast(null);
        setSavedScan({ name: record.name, folderName: folder?.name, eventId: folder?.eventId ?? undefined });
      } else if (after === 'next') {
        if (capture.via === 'manual' && mode === 'type') startTyping();
      } else if (result.outcome === 'saved') {
        // Keep the owner-scoped retry status visible after a device-only save.
        router.push(returnTo ?? (withoutEvent ? '/people' : `/folders/${folderId}`));
      }
    },
    [capture, draft, folder, folderId, withoutEvent, returnTo, router, startTyping, mode]
  );

  async function syncNow() {
    // `force`, because this is the user asking. An automatic drain declines an all-blocked
    // queue; a deliberate tap is evidence something may have changed since it was judged.
    const result = await drain({ force: true });
    const summary = await pendingSummary();
    setPending(summary);

    // Reporting only `synced > 0` was half the original bug: every other outcome looked
    // identical to doing nothing, which is precisely what "Sync now doesn't work" meant.
    const uploaded = result.synced + result.foldersSynced;
    setToast(
      result.authExpired
        ? 'Sign in again and these will upload'
        : uploaded > 0
          ? `Uploaded ${uploaded}${summary.blocked ? ` · ${summary.blocked} still stuck` : ''}`
          : result.batchRefused
            ? 'The server refused the upload — your captures are safe'
            : summary.blocked > 0
              ? `${summary.blocked} cannot upload — open People to fix`
              : result.skipReason === 'offline'
                ? 'No network yet'
                : result.skipReason === 'no-owner'
                  ? 'These were captured on another account'
                  : result.skipped
                    ? 'Nothing to upload'
                    : 'Still offline'
    );
    setTimeout(() => setToast(null), summary.blocked > 0 || result.authExpired ? 6000 : 2500);
  }

  if (savedScan) {
    const closeHref = returnTo ?? (withoutEvent ? '/people' : `/folders/${folderId}`);
    return (
      <main className="fixed inset-0 overflow-y-auto bg-[var(--paper)] px-5 text-[var(--ink)]">
        <section className="mx-auto flex min-h-full max-w-md flex-col justify-center gap-5 py-10">
          <p role="status" className="flex items-center gap-2 text-sm font-semibold text-[var(--accent)]">
            <span aria-hidden="true" className="material-symbols-outlined">check_circle</span>Saved to People
          </p>
          <div>
            <h1 className="ty-section break-words">{savedScan.name}</h1>
            {savedScan.folderName && <p className="ty-meta mt-1 break-words">{savedScan.folderName}</p>}
          </div>
          <div className="rule-y py-5">
            <p className="mb-3 text-sm text-[var(--ink-2)]">Give them a QR or link. Once they accept, you’ll each have the other’s shared details.</p>
            <ExchangeCardsButton label="Share my card back" eventId={savedScan.eventId} returnTo={scanReturnPath} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button tone="secondary" className="min-h-11" icon="qr_code_scanner" onClick={() => setSavedScan(null)}>Scan another</Button>
            <ButtonLink href={closeHref} tone="quiet" className="min-h-11">Done</ButtonLink>
          </div>
        </section>
      </main>
    );
  }

  return (
    <div className="fixed inset-0 flex flex-col bg-[var(--paper)]">
      {/* ── Top bar ─────────────────────────────────────────────────────── */}
      <div
        className="relative z-10 flex items-center gap-2 px-3 pb-2"
        style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}
      >
        <Link
          href={returnTo ?? (withoutEvent ? '/people' : folderId ? `/folders/${folderId}` : '/folders')}
          aria-label="Close the scanner"
          className="grid h-11 w-11 shrink-0 place-items-center r-touch bg-[var(--raised)] text-[var(--ink)] [touch-action:manipulation]"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[20px]">close</span>
        </Link>

        <button
          type="button"
          onClick={() => setChoosingFolder(true)}
          className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 r-touch bg-[var(--surface)] px-4 py-2.5 text-[13px] font-semibold text-[var(--ink)] [touch-action:manipulation]"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[17px]">folder</span>
          <span className="truncate">{withoutEvent ? GENERAL_FOLDER_NAME : folder ? folder.name : 'Choose where to save'}</span>
          <span aria-hidden="true" className="material-symbols-outlined text-[17px]">expand_more</span>
        </button>

        <Link
          href={`/card?returnTo=${encodeURIComponent(scanReturnPath)}`}
          aria-label="Show my own code"
          title="Show my code"
          className="grid h-11 w-11 shrink-0 place-items-center r-touch bg-[var(--raised)] text-[var(--accent)] [touch-action:manipulation]"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[20px]">qr_code_2</span>
        </Link>
      </div>

      {/* ── Capture surface ───────────────────────────────────────────────── */}
      <div id="capture-mode" role="tabpanel" aria-labelledby={`mode-${mode}`} className="relative min-h-0 flex-1">
        {!folder && !withoutEvent ? (
          <div className="grid h-full place-items-center px-6 text-center">
            <div>
              <p className="text-[17px] font-semibold text-[var(--ink)]">{choices.loading ? 'Loading your folders' : choices.error ? 'Your folders could not load' : 'Choose where to save'}</p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--ink-2)]">
                {choices.error ?? (!choices.loading && folderId
                  ? 'That event folder is unavailable. Choose where to save this person.'
                  : 'Choose an event folder, or save people without an event.')}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <Button className="min-h-11" tone="secondary" onClick={() => setChoosingFolder(true)}>
                  Choose a folder
                </Button>
                <Button className="min-h-11" tone="secondary" onClick={chooseWithoutEvent}>{GENERAL_FOLDER_NAME}</Button>
              </div>
            </div>
          </div>
        ) : mode === 'qr' ? (
          <QrScanner onDetect={onDetect} paused={Boolean(capture)} onTypeDetails={() => selectMode('type')} />
        ) : mode === 'type' ? (
          /**
           * The typed panel. Its whole job is one big target.
           *
           * Placed low on purpose — `justify-end` with generous bottom padding — because this
           * screen is used one-handed while standing, and the bottom third is the only part of a
           * phone a thumb reaches without regripping. A centred button looks tidier in a
           * screenshot and is worse in a corridor.
           */
          <div className="mx-auto flex h-full max-w-lg flex-col justify-end px-6 pb-8 text-center">
            <p className="text-[20px] font-semibold text-[var(--ink)]">Add a person by hand</p>
            <p className="mx-auto mt-2 max-w-[300px] text-[13px] leading-relaxed text-[var(--ink-2)]">
              Start with a name. Add their company, a conversation note or a reminder when you’re ready.
            </p>
            <div className="mt-6">
              <Button tone="primary" full onClick={startTyping}>
                Add someone
              </Button>
            </div>
            <p className="mt-3 text-[12px] text-[var(--ink-2)]">
              Offline contacts sync when you reconnect.
            </p>
          </div>
        ) : (
          <PrintedCardCapture onType={() => selectMode('type')} onReview={person => {
            startTyping();
            setDraft(reviewDraft(person));
            setShowAllFields(true);
          }} />
        )}

        {/* Recent captures, so it visibly works even when the sheet is closed. */}
        {recent.length > 0 && !capture && (
          <div className="pointer-events-none absolute inset-x-0 bottom-20 flex flex-col items-center gap-1.5 px-4">
            {recent.map((name, index) => (
              <span
                key={`${name}-${index}`}
                className="rounded-full bg-black/80 px-3 py-1 text-[12px] font-semibold text-white"
                style={{ opacity: 1 - index * 0.3 }}
              >
                ✓ {name}
              </span>
            ))}
          </div>
        )}

        {/* ── Pending uploads ───────────────────────────────────────────────
            INSIDE this container rather than positioned against the screen, so it floats over the
            capture surface and cannot collide with the mode switcher below it. It used to be
            `absolute bottom-0` on the root, which the switcher now occupies. */}
        {pending.total > 0 && !capture && (
          <div className="absolute inset-x-0 bottom-0 z-20 p-3">
            <button
              type="button"
              onClick={syncNow}
              className={`mx-auto flex min-h-11 items-center gap-2 rounded-full px-4 py-2 text-[12px] font-semibold [touch-action:manipulation] ${
                pending.blocked > 0 ? 'bg-[var(--paper)]/95 text-[var(--live)]' : 'bg-[var(--surface)]/95 text-[var(--ink)]'
              }`}
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                {pending.blocked > 0 ? 'error' : 'cloud_upload'}
              </span>
              {/* Two counts, because they mean opposite things: one is patience, one is a problem. */}
              {pending.blocked > 0 ? (
                <>
                  <span className="tnum">{pending.blocked}</span> cannot upload
                  {pending.waiting > 0 && (
                    <>
                      {' · '}
                      <span className="tnum">{pending.waiting}</span> waiting
                    </>
                  )}
                  {' — tap to retry'}
                </>
              ) : (
                <>
                  <span className="tnum">{pending.waiting}</span> waiting to upload — tap to retry
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {/* ── Mode switcher ────────────────────────────────────────────────────
          A REAL FLEX CHILD, not an absolutely-positioned bar. Everything else on this screen floats
          over the camera, and adding one more absolute element at the bottom is how the sync chip
          and the switcher would have ended up on top of each other on a short viewport. As a flex
          row it cannot overlap anything by construction, and it owns the home-indicator inset.

          44px minimum per button (`h-11`), which is the WCAG 2.5.5 floor this work holds to and
          which several controls elsewhere in the app currently miss. */}
      <div
        role="tablist"
        aria-label="How to record somebody"
        className="relative z-10 mx-auto flex w-full max-w-lg shrink-0 items-center gap-1 px-3 pt-2"
        style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}
      >
        {MODES.map((option, index) => {
          const active = option.id === mode;
          return (
            <button
              key={option.id}
              type="button"
              role="tab"
              id={`mode-${option.id}`}
              aria-controls="capture-mode"
              tabIndex={active ? 0 : -1}
              aria-selected={active}
              onClick={() => selectMode(option.id)}
              onKeyDown={event => {
                const targets: Record<string, number> = {
                  ArrowLeft: (index + MODES.length - 1) % MODES.length,
                  ArrowRight: (index + 1) % MODES.length,
                  Home: 0, End: MODES.length - 1,
                };
                const target = MODES[targets[event.key]];
                if (!target) return;
                event.preventDefault();
                document.getElementById(`mode-${target.id}`)?.focus();
                // Only an explicit activation opens the manual-entry dialog.
                setMode(target.id);
              }}
              className={`flex h-11 flex-1 items-center justify-center gap-1.5 r-touch text-[12.5px] font-semibold [touch-action:manipulation] ${
                active ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'bg-[var(--surface)] text-[var(--ink-2)]'
              }`}
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[17px] max-[360px]:hidden">
                {option.icon}
              </span>
              {option.label}
            </button>
          );
        })}
      </div>

      {/* ── Toast + pending ───────────────────────────────────────────────
          `z-[80]`, ABOVE `Sheet`'s `z-[70]`. It was `z-20`, so every toast raised while a sheet was
          open rendered behind that sheet's backdrop — invisible. The scan root is `fixed` with
          `z-index: auto` and so creates no stacking context of its own, which is why the two
          numbers compete directly. `pointer-events-none` is what makes stacking it over a modal
          safe: it cannot intercept a tap meant for the sheet. */}
      {toast && (
        <div className="pointer-events-none absolute inset-x-0 top-20 z-[80] px-4">
          <p
            role="status"
            className="mx-auto max-w-[420px] rounded-2xl bg-[var(--surface)]/95 px-4 py-3 text-center text-[13px] font-medium leading-relaxed text-[var(--ink)]"
          >
            {toast}
          </p>
        </div>
      )}

      {/* ── The capture card ────────────────────────────────────────────── */}
      {capture && (
        <Sheet
          open
          onClose={closeCapture}
          // A typed entry has no "that" to refer to — nothing was scanned — so the empty-state
          // title asks the question the form is actually asking.
          title={capture.via === 'card' && capture.state !== 'ready' ? 'PulseBLR card' : draft.name.trim() || (capture.via !== 'manual' ? 'Who was that?' : 'Who did you meet?')}
          subtitle={withoutEvent ? GENERAL_FOLDER_NAME : folder ? `Into ${folder.name}` : undefined}
          initialFocus={mode === 'type' ? 'input' : undefined}
          labelledBy="capture-title"
          footer={capture.via === 'card' && capture.state !== 'ready' ? undefined :
            <div className="flex items-center gap-2">
              <Button className="min-h-11" tone="primary" full onClick={() => save(mode === 'type' ? 'next' : 'review')} disabled={saving}>
                {saving ? 'Saving…' : mode === 'type' ? 'Save & add next' : 'Save contact'}
              </Button>
              <Button className="min-h-11 shrink-0 whitespace-nowrap" tone="quiet" onClick={() => save(mode === 'type' ? 'close' : 'next')} disabled={saving}>
                {mode === 'type' ? 'Save & close' : 'Save & scan next'}
              </Button>
            </div>
          }
        >
          {/* THE FIRST THING IN THE SCROLLPORT, above even the Connect button, so a refusal is on
              screen without scrolling on a phone. `error` rather than `warn` because both cases it
              carries are things the save declined to do, and it does NOT time out: the `lost`
              outcome is asking the user to preserve what they typed. `Banner` sets `role="status"`,
              and being inside the dialog means a screen reader meets it within the modal it
              applies to rather than in a live region the modal has hidden. */}
          {sheetError && (
            <div className="mb-4">
              <Banner tone="error">{sheetError}</Banner>
            </div>
          )}

          {/**
           * The Connect button is FIRST and is a real tap, which is what makes it work: an
           * https linkedin.com/in/<slug> URL is claimed by the LinkedIn app through iOS
           * universal links and Android App Links, so it opens the app when installed and the
           * browser when not. A `linkedin://` scheme is never used — those forms are all from
           * 2013-2015 and unverifiable.
           */}
          {capture.via === 'qr' && capture.parsed.actionUrl && (
            <div className="mb-4">
              <ButtonLink
                href={capture.parsed.actionUrl}
                external
                tone="secondary"
                full
                icon="open_in_new"
              >
                {capture.parsed.actionLabel ?? 'Open profile'}
              </ButtonLink>
              <p className="mt-1.5 text-center text-[12px] text-[var(--ink-2)]">
                {capture.parsed.actionHint ?? (capture.parsed.kind === 'linkedin'
                  ? 'The QR shares a LinkedIn link. Confirm their name and add any details they give you.'
                  : 'Review the details from this code before saving.')}
              </p>
            </div>
          )}

          {capture.via === 'qr' && capture.parsed.reason && (
            <div className="mb-4">
              <Banner tone="warn">{capture.parsed.reason}</Banner>
            </div>
          )}

          {capture.via === 'card' && capture.state !== 'ready' ? (
            capture.state === 'loading' ? (
              <div role="status" aria-label="Loading published card details" className="space-y-3"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-24 w-full" /><p className="text-[13px] text-[var(--ink-2)]">Loading their published details…</p></div>
            ) : (
              <div className="space-y-4">
                <Banner tone="error">{capture.message}</Banner>
                <Button className="min-h-11" full tone="primary" onClick={() => void resolveCard(capture.raw, { token: capture.token, eventToken: capture.eventToken }, { clientId: capture.clientId, scannedAt: capture.scannedAt })}>Retry card</Button>
                <Button className="min-h-11" full tone="secondary" onClick={() => {
                  setMode('type');
                  startTyping();
                  setCapture(current => current?.via === 'manual' ? { ...current, raw: capture.raw } : current);
                }}>Type their details instead</Button>
              </div>
            )
          ) : <>
          {capture.via === 'card' && capture.state === 'ready' && (capture.card.photoUrl || capture.card.eventLabel) && (
            <div className="mb-4 flex items-center gap-3">
              {capture.card.photoUrl && <PersonPortrait name={capture.card.displayName} photoUrl={capture.card.photoUrl} className="h-16 w-16 text-[20px]" />}
              {capture.card.eventLabel && <p className="min-w-0 break-words text-[13px] text-[var(--ink-2)]">Published for {capture.card.eventLabel}</p>}
            </div>
          )}
          <fieldset disabled={saving} className="min-w-0 border-0 p-0">
          <ContactFields
            key={capture.clientId}
            tagSuggestions={tagVocabulary}
            draft={draft}
            onChange={setDraft}
            showAll={showAllFields}
            onToggleShowAll={() => setShowAllFields(true)}
            // Only for a typed entry. See the prop's own note: after a scan the card is prefilled
            // and the keyboard would cover the fields being checked.
            autoFocusName={mode === 'type'}
          />
          </fieldset>
          </>}
        </Sheet>
      )}

      {/* ── Folder picker ───────────────────────────────────────────────── */}
      <Sheet
        open={choosingFolder}
        onClose={() => setChoosingFolder(false)}
        // "Scan into" was accurate when scanning was the only way in. Two of the three modes do not
        // scan anything.
        title="Record people into"
        labelledBy="folder-picker-title"
        footer={
          <ButtonLink className="min-h-11" href="/folders" tone="quiet" full icon="create_new_folder">
            Manage folders
          </ButtonLink>
        }
      >
        <div className="mb-4"><Button className="min-h-11" full tone="secondary" disabled={saving} aria-pressed={withoutEvent} onClick={chooseWithoutEvent}>{GENERAL_FOLDER_NAME}</Button></div>
        <FolderPicker {...choices} folders={folders} onRetry={() => void choices.load()} onCreated={choices.include} selectedId={folderId} disabled={saving} onSelect={option => {
          setFolderId(option._id);
          setChoosingFolder(false);
          if (mode === 'type') { initialTypeOpenedRef.current = true; startTyping(); }
        }} />
      </Sheet>
    </div>
  );
}
