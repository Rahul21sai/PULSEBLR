'use client';

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import AppShell from '../AppShell';
import FacetRail, { FacetToggle } from '../FacetRail';
import MergeSheet, { sharedKeyEvidence } from '@/app/people/MergeSheet';
import PersonPortrait from './PersonPortrait';
import CollectedCards from '../cards/CollectedCards';
import rowStyles from './PeopleDirectoryRow.module.css';
import WorkspaceCapture from './WorkspaceCapture';
import DirectoryActions from './DirectoryActions';
import styles from './directory.module.css';
import ExchangeCardsButton from './ExchangeCardsButton';
import WorkspaceNextAction from './WorkspaceNextAction';
import Sheet from '../Sheet';
import { Banner, Button, ButtonLink, Skeleton } from '../ui';
import { safeCallbackUrl } from '@/lib/auth-callback-url';
import cardStyles from '../cards/CardDesign.module.css';
import { mergeWorkspacePeopleParams, peopleCardView, peopleDirectoryHref, readWorkspacePeopleParams } from '@/lib/people/workspace-query';
import { selectedEventEncounter } from '@/lib/people/workspace-context';
import { dayHeading, relativeTime, shortDateIST } from '@/lib/format';
import {
  INTERACTION_ICON,
  INTERACTION_LABEL,
  personIdentityLine,
  type InteractionDTO,
  type MergePair,
  type PersonDTO,
  type PersonFacets,
} from '@/lib/person-types';

/**
 * EVERYONE YOU HAVE MET — one card per HUMAN, with their history inside it.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────────
 * WHAT CHANGED, AND WHY IT IS NOT A RESKIN. This page used to list `Contact` — CAPTURES, not people.
 * The same human met three times was three cards, with three notes and three follow-up dates, and
 * the entire product surface for the duplicate `contactKey` had detected was a `met 3 x` badge.
 *
 * It now lists `Person`. Three consequences, each of which was previously impossible:
 *
 *   · ONE CARD PER HUMAN, with the encounters collapsed INSIDE it. The owner's instruction was
 *     precisely this: "than making 3 card we can add them like history or met before in the card
 *     section that make it clean". So the history is a disclosure in the card, not a second page and
 *     not three cards.
 *   · THE ROW OPENS. `/people/[id]` exists, and the summary block is a link to it. Before this the
 *     only contact editor lived inside `app/folders/[id]/page.tsx`, so correcting a misread name
 *     meant remembering which event you met them at.
 *   · "MET MORE THAN ONCE" IS ONE PREDICATE. On `Contact` it was a two-stage query, and the first
 *     attempt post-filtered the page — so the list narrowed to two rows under a heading that read
 *     "6 people", because `countDocuments` had run against the unfiltered filter.
 *
 * THE FILTER STATE LIVES IN THE URL. It was React state only, which broke three things at once: a
 * filtered view could not be shared, it did not survive a reload, and — now that rows navigate — it
 * was destroyed by pressing Back from a person. `replaceState` rather than `pushState`, following the
 * feed: filtering is exploratory, and an entry per chip means twelve Back presses to leave the page.
 * A URL that is CORRECT when copied matters far more than one that is undoable.
 *
 * SELECTION IS AN EXPLICIT MODE, and that answers a genuine conflict rather than a preference. A card
 * cannot be both a checkbox target and a link target: nesting a control inside an anchor is invalid
 * HTML, and the alternative — an absolutely-positioned link overlay with `pointer-events` juggling —
 * wrecks focus order. So "Select" switches the rows from links to selection targets, reveals the bulk
 * bar, and Escape or Cancel leaves. One mode, one meaning per tap.
 *
 * BULK TAGGING IS PERSON-LEVEL, through `POST /api/people/tags`. The old bar wrote to
 * `/api/contacts/tags` with CAPTURE ids, which this page no longer has. Doing it as a loop of PATCHes
 * from here would be forty requests each running a full recompute, any of which can fail halfway with
 * no way for the user to tell which half landed; the route does the whole batch in three queries.
 *
 * THE CSV EXPORT GOES THROUGH `/api/people/export`, which shares `buildPersonFilter` with the list —
 * so what downloads is what is on screen. It is fetched rather than linked, because a bare `<a>` turns
 * a 500 into a raw error page and loses the filtered view. Both are documented defects it avoids.
 * ─────────────────────────────────────────────────────────────────────────────────────────────────
 */

const EMPTY_FACETS: PersonFacets = {
  total: 0,
  companies: [],
  tags: [],
  tagVocabulary: [],
  targetCount: 0,
  followUpCount: 0,
  repeatCount: 0,
};

type Sort = 'recent' | 'oldest' | 'name' | 'company' | 'followUp' | 'met';

const SORT_OPTIONS: Array<{ value: Sort; label: string }> = [
  { value: 'recent', label: 'Last contacted' },
  { value: 'followUp', label: 'Follow-ups' },
  { value: 'met', label: 'Met most often' },
  { value: 'name', label: 'Name' },
  { value: 'company', label: 'Company' },
  { value: 'oldest', label: 'Gone quiet longest' },
];

const DEFAULT_SORT: Sort = 'recent';


export type PeopleWorkspaceProps = {
  embedded?: boolean;
  eventContext?: { id: string; title: string } | null;
  onClearEvent?: () => void;
  returnTo?: string;
};

export default function PeopleWorkspace({ embedded = false, eventContext = null, onClearEvent, returnTo }: PeopleWorkspaceProps) {
  const { data: session, status } = useSession();
  const userId = session?.user?.id ?? null;
  const [storedPeople, setPeople] = useState<PersonDTO[]>([]);
  const [storedFacets, setFacets] = useState<PersonFacets>(EMPTY_FACETS);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [facetError, setFacetError] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const filtersButton = useRef<HTMLButtonElement>(null);
  const manualCapture = useRef<{ start: () => void }>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters — every one of these is mirrored into the URL below.
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [company, setCompany] = useState<string | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [eventId, setEventId] = useState<string | null>(null);
  const [targetOnly, setTargetOnly] = useState(false);
  const [followUpDue, setFollowUpDue] = useState(false);
  const [repeatOnly, setRepeatOnly] = useState(false);
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const [cardView, setCardView] = useState(!embedded);

  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [nextSkip, setNextSkip] = useState(0);

  const [pairs, setPairs] = useState<MergePair[]>([]);
  const [pairsFor, setPairsFor] = useState<string | null>(null);
  const [mergeOpen, setMergeOpen] = useState(false);

  /** Which cards have their history open. Per-card, so opening one does not open forty. */
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  /**
   * SELECTION MODE. Off by default, because the common intent on this page is to open somebody.
   * While it is on, a row is a selection target rather than a link — see the file header for why that
   * has to be a mode and not an overlay.
   */
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkTag, setBulkTag] = useState('');
  const [tagging, setTagging] = useState(false);
  const [exporting, setExporting] = useState(false);

  /**
   * READ THE URL ONCE, BEFORE ANY WRITE.
   *
   * The guard is not ceremony: the writer effect runs on mount too, and without it the first render
   * would overwrite a shared link's parameters with the empty defaults — so opening somebody's
   * filtered link would erase the filter before it was ever applied.
   */
  const hydrated = useRef(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      const current = new URLSearchParams(window.location.search);
      const p = embedded ? readWorkspacePeopleParams(current) : current;
      const initialQ = p.get('q') ?? '';
      if (initialQ) {
        setQ(initialQ);
        // Set the debounced value too, or the first fetch runs unfiltered and the results visibly
        // change under the user a quarter of a second after the page opens.
        setDebouncedQ(initialQ);
      }
      if (p.get('company')) setCompany(p.get('company'));
      if (p.get('tag')) setTag(p.get('tag')!.toLowerCase());
      if (p.get('folderId')) setFolderId(p.get('folderId'));
      if (!embedded && p.get('eventId')) setEventId(p.get('eventId'));
      setCardView(peopleCardView(p, embedded));
      if (p.get('targetOnly') === 'true') setTargetOnly(true);
      if (p.get('followUpDue') === 'true') setFollowUpDue(true);
      if (p.get('repeatOnly') === 'true') setRepeatOnly(true);
      const urlSort = p.get('sort') as Sort | null;
      if (urlSort && SORT_OPTIONS.some(o => o.value === urlSort)) setSort(urlSort);
      hydrated.current = true;
      setReady(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [embedded]);

  // Debounced, so typing does not fire a request per keystroke. 250 ms matches the feed's search.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(q.trim()), 250);
    return () => clearTimeout(timer);
  }, [q]);

  /** Mirror the view into the URL. Only non-default values, so a clean view stays a clean `/people`. */
  useEffect(() => {
    if (!hydrated.current) return;
    const p = new URLSearchParams();
    if (debouncedQ) p.set('q', debouncedQ);
    if (company) p.set('company', company);
    if (tag) p.set('tag', tag);
    if (folderId) p.set('folderId', folderId);
    if (!embedded && eventId) p.set('eventId', eventId);
    if (!embedded && !cardView) p.set('view', 'list');
    if (targetOnly) p.set('targetOnly', 'true');
    if (followUpDue) p.set('followUpDue', 'true');
    if (repeatOnly) p.set('repeatOnly', 'true');
    // Tracks the DEFAULT constant rather than a hardcoded string. Inline the literal and a later
    // change to the default silently inverts this: the default gets written and the non-default
    // dropped, which is how `/` once rendered a ranked feed while the URL claimed nothing.
    if (sort !== DEFAULT_SORT) p.set('sort', sort);

    const current = new URLSearchParams(window.location.search);
    // Home owns the selected event. Read its latest URL value at the write, never from a prior render.
    if (embedded && current.has('people.eventId')) p.set('eventId', current.get('people.eventId')!);
    const qs = (embedded ? mergeWorkspacePeopleParams(current, p) : p).toString();
    const next = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
    if (next !== window.location.pathname + window.location.search + window.location.hash) {
      window.history.replaceState(null, '', next);
    }
  }, [debouncedQ, company, tag, folderId, eventId, targetOnly, followUpDue, repeatOnly, sort, embedded, cardView]);

  const effectiveEventId = embedded ? eventContext?.id ?? null : eventId;
  const params = useMemo(() => {
    const p = new URLSearchParams();
    if (debouncedQ) p.set('q', debouncedQ);
    if (company) p.set('company', company);
    if (tag) p.set('tag', tag);
    if (folderId) p.set('folderId', folderId);
    if (effectiveEventId) p.set('eventId', effectiveEventId);
    if (targetOnly) p.set('targetOnly', 'true');
    if (followUpDue) p.set('followUpDue', 'true');
    if (repeatOnly) p.set('repeatOnly', 'true');
    p.set('sort', sort);
    return p;
  }, [debouncedQ, company, tag, folderId, effectiveEventId, targetOnly, followUpDue, repeatOnly, sort]);

  const requestKey = `${userId ?? ''}:${params.toString()}`;
  const listAbort = useRef<AbortController | null>(null);
  const people = status === 'authenticated' && userId && loadedFor === requestKey ? storedPeople : [];
  // Keep filter choices mounted while their counts refresh, scoped to the signed-in owner.
  const haveDirectoryFacets = !embedded && status === 'authenticated' && !!userId && !!loadedFor?.startsWith(userId + ':');
  const facets = haveDirectoryFacets || loadedFor === requestKey ? storedFacets : EMPTY_FACETS;
  const selectedFolder = facets.folders?.find(item => item.folderId === folderId);
  const exchangeEventId = effectiveEventId ?? selectedFolder?.eventId ?? undefined;
  const eventTitle = eventContext?.title ?? facets.events?.find(item => item.eventId === exchangeEventId)?.title ??
    (selectedFolder?.eventId === exchangeEventId ? selectedFolder?.eventTitle : undefined);
  const scanContext = effectiveEventId ? { id: effectiveEventId, title: eventTitle ?? 'Selected event' } : null;
  const resultsLoading = status === 'loading' || !ready || loading || loadedFor !== requestKey;
  const showCards = cardView && !embedded && !selecting;
  const viewHref = peopleDirectoryHref(params, embedded || cardView);
  function eventFor(person: PersonDTO) {
    return embedded || !eventId ? eventContext : {
      id: eventId,
      title: eventTitle || person.recent?.find(item => item.eventId === eventId && item.eventTitle)?.eventTitle || 'the selected event',
    };
  }
  function encounterFor(person: PersonDTO) {
    const event = eventFor(person);
    return event ? selectedEventEncounter(event, person.recent ?? []) : encounterLine(person);
  }
  const safeReturnTo = safeCallbackUrl(returnTo ?? viewHref);
  const returnUrl = new URL(safeReturnTo, 'https://pulseblr.local');
  const closeHref = embedded
    ? `${returnUrl.pathname}?${mergeWorkspacePeopleParams(returnUrl.searchParams, params)}${returnUrl.hash}`
    : safeReturnTo;

  const load = useCallback(async () => {
    if (!ready || status !== 'authenticated' || !userId) return;
    listAbort.current?.abort();
    const controller = new AbortController();
    listAbort.current = controller;
    setLoading(true);
    setLoadingMore(false);
    try {
      // Both in one round trip, so the rows and the counts beside them describe the same moment.
      const [listResult, facetResult] = await Promise.allSettled([
        fetch(`/api/people?${params}`, { cache: 'no-store', signal: controller.signal }),
        fetch(`/api/people/facets?${params}`, { cache: 'no-store', signal: controller.signal }),
      ]);
      if (listResult.status !== 'fulfilled') throw new Error();
      const listRes = listResult.value;
      if (!listRes.ok) throw new Error(`HTTP ${listRes.status}`);
      const list = await listRes.json();
      let nextFacets = EMPTY_FACETS;
      let nextFacetError: string | null = null;
      try {
        if (facetResult.status !== 'fulfilled' || !facetResult.value.ok) throw new Error();
        nextFacets = await facetResult.value.json();
      } catch {
        nextFacetError = 'Could not load People filters. Your people are still available; try again.';
      }
      if (controller.signal.aborted) return;
      setPeople(list.people ?? []);
      setTotal(list.total ?? 0);
      setHasMore(Boolean(list.hasMore));
      setNextSkip(list.nextSkip ?? 0);
      setFacets(nextFacets);
      setFacetError(nextFacetError);
      setError(null);
      setLoadedFor(requestKey);
    } catch {
      if (controller.signal.aborted) return;
      setPeople([]);
      setFacets(EMPTY_FACETS);
      setFacetError(null);
      setLoadedFor(requestKey);
      setError('Could not load your people. Nothing has been lost — try again in a moment.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [params, ready, status, userId, requestKey]);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => { clearTimeout(timer); listAbort.current?.abort(); };
  }, [load]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setNotice(null);
      setMergeOpen(false);
      setAdvancedOpen(false);
      setExpanded(new Set());
      setSelecting(false);
      setSelected(new Set());
      setBulkTag('');
    }, 0);
    return () => clearTimeout(timer);
  }, [userId, status]);

  /**
   * Duplicate suggestions, fetched ONCE rather than on every filter change.
   *
   * "Are two of these the same person" is a property of the whole collection, not of the current
   * filter — a duplicate hidden by a company chip is still a duplicate. Refetching it per keystroke
   * would also mean running the shared-key aggregate on every letter typed into the search box.
   */
  const loadPairs = useCallback(async () => {
    if (embedded || status !== 'authenticated' || !userId) return;
    try {
      const res = await fetch('/api/people/merge', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      setPairs(Array.isArray(data.pairs) ? data.pairs : []);
      setPairsFor(userId);
    } catch {
      /* A missing suggestion banner is not worth an error state. */
    }
  }, [embedded, status, userId]);

  // Deferred with a zero timeout for the same reason the list fetch above is: `react-hooks/
  // set-state-in-effect` refuses a setState reached synchronously from an effect body, and every
  // fetching page in this repo defers instead of disabling the rule.
  useEffect(() => {
    const timer = setTimeout(() => void loadPairs(), 0);
    return () => clearTimeout(timer);
  }, [loadPairs]);

  /**
   * Escape leaves selection mode.
   *
   * Every other dismissible surface here answers Escape — `Sheet` does it by hand, because the pattern
   * it replaced did not until it was fixed — and a mode with no keyboard exit is a trap for anyone not
   * using a mouse. Bound at the document, because the rows do not contain focus.
   */
  useEffect(() => {
    if (!selecting) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      setSelecting(false);
      setSelected(new Set());
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [selecting]);

  const activeFilters = Boolean(
    debouncedQ || company || tag || folderId || effectiveEventId || targetOnly || followUpDue || repeatOnly
  );

  function clearFacetFilters() {
    setCompany(null);
    setTag(null);
    setFolderId(null);
    if (!embedded) setEventId(null);
    setTargetOnly(false);
    setFollowUpDue(false);
    setRepeatOnly(false);
  }

  function clearAll() {
    setQ('');
    clearFacetFilters();
  }

  /**
   * Picking the follow-up sort turns the follow-up FILTER on with it.
   *
   * `buildPersonSort('followUp')` is `{ nextActionAt: 1 }`, and ascending Mongo order puts NULLS
   * FIRST — so on its own that sort leads with everybody who has no follow-up at all, the exact
   * opposite of what the label promises. `lib/people/query.ts` deliberately does not fold the filter
   * into the sort (a sort that silently changes the result set is worse), which makes pairing them
   * this UI's job.
   */
  function pickSort(next: Sort) {
    setSort(next);
    if (next === 'followUp') setFollowUpDue(true);
  }

  async function loadMore() {
    // Share the list request's lifetime. Switching account or filters aborts pagination too.
    const signal = listAbort.current?.signal;
    if (!signal || signal.aborted || loadedFor !== requestKey) return;
    setLoadingMore(true);
    try {
      const more = new URLSearchParams(params);
      more.set('skip', String(nextSkip));
      const res = await fetch(`/api/people?${more}`, { cache: 'no-store', signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (signal.aborted) return;
      // Deduped by id: a person written between page 1 and page 2 shifts the offset and would
      // otherwise appear twice — a real hazard on a page whose data is still being captured.
      setPeople(current => {
        const seen = new Set(current.map(p => p._id));
        return [...current, ...(data.people ?? []).filter((p: PersonDTO) => !seen.has(p._id))];
      });
      setHasMore(Boolean(data.hasMore));
      setNextSkip(data.nextSkip ?? nextSkip);
    } catch {
      if (signal.aborted) return;
      setError('Could not load more.');
    } finally {
      if (!signal.aborted) setLoadingMore(false);
    }
  }

  function flash(message: string) {
    setNotice(message);
    setTimeout(() => setNotice(null), 5000);
  }

  function leaveSelection() {
    setSelecting(false);
    setSelected(new Set());
    setBulkTag('');
  }

  /**
   * Apply or remove one tag across everybody selected, in a SINGLE request.
   *
   * The route reports `matched` separately from `requested`, and the gap is worth surfacing: an id that
   * has become a merge tombstone since the page loaded does not match the route's scoped filter, and
   * silently tagging fewer people than were named is how somebody stops trusting the feature.
   */
  async function applyBulkTag(mode: 'add' | 'remove') {
    const value = bulkTag.trim();
    if (!value || !selected.size) return;
    setTagging(true);
    setError(null);
    try {
      const res = await fetch('/api/people/tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ personIds: [...selected], [mode]: [value] }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        // The route names the field it refused; showing that beats a generic apology.
        setError(
          typeof data.error === 'string' ? data.error : `Could not apply that (${res.status}).`
        );
        return;
      }
      const tagged = Number(data.tagged ?? 0);
      const matched = Number(data.matched ?? 0);
      const requested = Number(data.requested ?? selected.size);
      flash(
        `${mode === 'add' ? 'Tagged' : 'Untagged'} ${tagged} ${
          tagged === 1 ? 'person' : 'people'
        } "${value.toLowerCase()}".` +
          (matched < requested
            ? ` ${requested - matched} could not be found — they may have been merged.`
            : '')
      );
      leaveSelection();
      await load();
    } catch {
      setError('Could not reach the server. Nothing was changed.');
    } finally {
      setTagging(false);
    }
  }

  /**
   * Download the CSV — as a FETCH, not a bare `<a href>`.
   *
   * The anchor version is a documented defect on the folder export: a 500 navigates the browser to a
   * raw error page and the user loses the filtered view they were looking at. Fetching keeps the
   * failure on this page, gives the button a real pending state, and lets the error be a sentence.
   *
   * The query string is `params` VERBATIM — the same object the list and the facets are fetched with —
   * which is what makes "exactly what is on screen" true by construction rather than by intention.
   */
  async function exportCsv() {
    setExporting(true);
    setError(null);
    try {
      const res = await fetch(`/api/people/export?${params}`);
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        setError(typeof data.error === 'string' ? data.error : `Could not export (${res.status}).`);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      // The server sends a `Content-Disposition` filename, but a blob URL carries no name of its own,
      // so it has to be restated or the browser saves a random id with no extension.
      link.download = 'people.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Revoked on the next tick, not immediately: revoking before the click has been handled cancels
      // the download in some browsers.
      setTimeout(() => URL.revokeObjectURL(url), 0);
      flash('Export downloaded.');
    } catch {
      setError('Could not reach the server, so nothing was downloaded.');
    } finally {
      setExporting(false);
    }
  }

  const targetToggle = <FacetToggle label="Target companies" count={facets.targetCount} active={targetOnly} onClick={() => setTargetOnly(value => !value)} />;
  const companyTagControls = <>
    <FacetRail
      title="Company"
      hint={embedded ? 'Employers we recognised from what people told you' : undefined}
      buckets={facets.companies}
      selected={company}
      onSelect={setCompany}
    />
    <FacetRail
      title="Your tags"
      kind="own"
      hint={embedded ? "Your own labels, for everything the registry can't know" : undefined}
      buckets={facets.tags}
      extra={facets.tagVocabulary.filter(value => !facets.tags.some(bucket => bucket.value === value)).map(value => ({ value, count: 0 }))}
      selected={tag}
      onSelect={setTag}
    />
  </>;

  const filterChips: { key: string; label: string; remove: () => void }[] = [];
  if (company) filterChips.push({ key: 'company', label: company, remove: () => setCompany(null) });
  if (tag) filterChips.push({ key: 'tag', label: '#' + tag, remove: () => setTag(null) });
  if (folderId) filterChips.push({ key: 'folder', label: selectedFolder?.name ?? 'Selected folder', remove: () => setFolderId(null) });
  if (eventId) filterChips.push({ key: 'event', label: eventTitle ?? 'Selected event', remove: () => setEventId(null) });
  if (targetOnly) filterChips.push({ key: 'target', label: 'Target companies', remove: () => setTargetOnly(false) });
  if (followUpDue) filterChips.push({ key: 'follow-up', label: 'Follow-ups', remove: () => setFollowUpDue(false) });
  if (repeatOnly) filterChips.push({ key: 'repeat', label: 'Met more than once', remove: () => setRepeatOnly(false) });

  if (status === 'unauthenticated' || (status === 'authenticated' && !userId)) {
    return <PeopleFrame embedded={embedded}>
      <div className={embedded ? 'py-4' : 'mx-auto max-w-[1100px] px-4 py-8 md:px-8'}>
        <h2 className="ty-section text-[var(--ink)]">Your people, kept private</h2>
        <p className="ty-body mt-3 max-w-[48ch] text-[var(--ink-2)]">Sign in to remember who you met, keep your notes, and follow up after an event.</p>
        <ButtonLink href={`/login?callbackUrl=${encodeURIComponent(closeHref)}`} className="mt-4 min-h-11">Sign in</ButtonLink>
      </div>
    </PeopleFrame>;
  }

  return (
    <PeopleFrame embedded={embedded}>
      <div className={embedded ? 'min-w-0' : styles.directory}>
        {embedded ? <div className="mb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="ty-section text-[var(--ink)]">People you&apos;ve met</h2>
            <span className="ty-meta">Private to you</span>
          </div>
          <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <p className="ty-meta min-w-0 flex-1 break-words text-[var(--ink-2)]">{eventContext ? `At ${eventContext.title}` : 'Across all your events'}</p>
            {eventContext && onClearEvent && <Button tone="quiet" size="sm" className="min-h-11" onClick={onClearEvent}>Clear selection</Button>}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <ButtonLink href={`/card?returnTo=${encodeURIComponent(closeHref)}`} tone="quiet" size="sm" icon="qr_code_2" className="min-h-11">My card</ButtonLink>
            <WorkspaceCapture key={`qr:${eventContext?.id ?? 'all'}`} eventContext={eventContext} returnTo={closeHref} label="Scan LinkedIn or card" className="min-h-11" />
            <ExchangeCardsButton eventId={exchangeEventId} eventLabel={eventTitle ?? undefined} returnTo={closeHref} onExchanged={load} />
            <WorkspaceCapture key={`type:${eventContext?.id ?? 'all'}`} eventContext={eventContext} returnTo={closeHref} mode="type" label="Add person" tone="quiet" className="min-h-11" />
            <ButtonLink href={viewHref} tone="quiet" size="sm" className="min-h-11">Full People view</ButtonLink>
          </div>
        </div> : <header className={styles.header}>
          <div className={styles.heading}>
            <h1 className={styles.title}>People</h1>
            <span className={styles.count} role="status" aria-atomic="true">
              {resultsLoading ? <span className="sr-only">Loading people</span> : !error && <>
                <span className="sr-only">{activeFilters ? 'Matching people: ' : 'Saved people: '}</span>
                {total.toLocaleString()}
              </>}
            </span>
          </div>
          <div className={styles.captureActions}>
            <WorkspaceCapture eventContext={scanContext} folderId={folderId ?? undefined} returnTo={closeHref}
              label="Scan a card" ariaLabel="Scan a card — LinkedIn QR or business card" className="min-h-11 px-4" />
            <ExchangeCardsButton eventId={exchangeEventId} eventLabel={eventTitle ?? undefined} returnTo={closeHref} onExchanged={load} />
          </div>
          <DirectoryActions key={userId} onAdd={() => manualCapture.current?.start()} addDisabled={status === 'loading'}
            canSelect={!resultsLoading && people.length > 0} selecting={selecting}
            onSelect={() => selecting ? leaveSelection() : setSelecting(true)}
            exporting={exporting} onExport={() => void exportCsv()} />
          <WorkspaceCapture eventContext={scanContext} folderId={folderId ?? undefined} returnTo={closeHref}
            mode="type" actionRef={manualCapture} />
        </header>}

        {embedded && <WorkspaceNextAction eventContext={eventContext} returnTo={closeHref} />}

        {error && loadedFor === requestKey && (
          <div className="mb-4">
            <Banner tone="error">{error}</Banner>
            <Button tone="quiet" size="sm" className="mt-2 min-h-11" onClick={() => void load()}>Try again</Button>
          </div>
        )}
        {notice && loadedFor === requestKey && (
          <div className="mb-4">
            <Banner tone="ok">{notice}</Banner>
          </div>
        )}

        <div className={embedded ? 'mb-3 flex flex-wrap items-center gap-2' : styles.toolbar}>
          <div className={embedded ? 'relative min-w-[220px] flex-1' : styles.search}>
            <span aria-hidden="true" className="material-symbols-outlined pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-[color:var(--ink-2)]">search</span>
            <input type={embedded ? 'text' : 'search'} value={q} onChange={e => setQ(e.target.value)}
              placeholder={embedded ? 'Name, company, role, or something you discussed' : 'Search by name, company or note'}
              aria-label="Search people"
              className="h-11 w-full r-touch bg-[var(--surface)] pl-10 pr-3 text-[14.5px] text-[color:var(--ink)] shadow-[inset_0_0_0_1px_var(--rule)] outline-none focus:shadow-[inset_0_0_0_2px_var(--accent)]" />
          </div>
          {!embedded && <>
            <button ref={filtersButton} type="button" className={styles.filtersTrigger}
              aria-haspopup="dialog" aria-expanded={advancedOpen} aria-controls={advancedOpen ? 'directory-filters' : undefined}
              onClick={() => setAdvancedOpen(true)}>
              <span className="material-symbols-outlined" aria-hidden="true">tune</span>
              Filters{filterChips.length > 0 && <span className={styles.filterCount}>{filterChips.length}</span>}
            </button>
            <div className={styles.sort}>
              <span className="material-symbols-outlined" aria-hidden="true">swap_vert</span>
              <select value={sort} onChange={e => pickSort(e.target.value as Sort)} aria-label="Sort people">
                {SORT_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
              <span className="material-symbols-outlined" aria-hidden="true">expand_more</span>
            </div>
          </>}
        </div>

        {!embedded && filterChips.length > 0 && <div className={styles.applied} role="group" aria-label="Active filters">
          {filterChips.map(chip => <button key={chip.key} type="button"
            aria-label={`Remove ${chip.label} filter`} onClick={() => { chip.remove(); filtersButton.current?.focus(); }}>
            {chip.label}<span className="material-symbols-outlined" aria-hidden="true">close</span>
          </button>)}
          <button type="button" className={styles.clearFilters} onClick={() => { clearFacetFilters(); filtersButton.current?.focus(); }}>Clear filters</button>
        </div>}

        {!embedded && pairsFor === userId && pairs.length > 0 && <div className={styles.duplicates}>
          <span>{pairs.length === 1 ? `Two records share ${sharedKeyEvidence(pairs[0].contactKey).what}.` : `${pairs.length} possible duplicate pairs.`}</span>
          <button type="button" onClick={() => setMergeOpen(true)}>Review duplicates</button>
        </div>}

        <div className={embedded ? 'mb-4 flex flex-wrap gap-2' : styles.presets} role="group" aria-label="People presets">
          <Button tone={sort === 'recent' && !followUpDue && !repeatOnly ? 'primary' : 'quiet'} size="sm" className="min-h-11" aria-pressed={sort === 'recent' && !followUpDue && !repeatOnly} onClick={() => { setSort('recent'); setFollowUpDue(false); setRepeatOnly(false); }}>Recent</Button>
          <Button tone={followUpDue ? 'primary' : 'quiet'} size="sm" className="min-h-11" aria-pressed={followUpDue} onClick={() => { setSort('followUp'); setFollowUpDue(true); setRepeatOnly(false); }}>Follow-ups</Button>
          <Button tone={repeatOnly ? 'primary' : 'quiet'} size="sm" className="min-h-11" aria-pressed={repeatOnly} onClick={() => { setSort('met'); setRepeatOnly(true); setFollowUpDue(false); }}>Met again</Button>
          {!embedded && !selecting && <div className="ml-auto flex" role="group" aria-label="People view">
            <button type="button" className="grid h-11 w-11 place-items-center" aria-pressed={!cardView}
              aria-label="List view" title="List view" onClick={() => setCardView(false)}>
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round"><path d="M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11" /></svg>
            </button>
            <button type="button" className="grid h-11 w-11 place-items-center" aria-pressed={cardView}
              aria-label="Card view" title="Card view" onClick={() => setCardView(true)}>
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round">
                <rect x="2" y="4" width="20" height="16" rx="3" /><circle cx="8" cy="10" r="2" />
                <path d="M5 16c0-3 6-3 6 0m3-6h5m-5 4h3" />
              </svg>
            </button>
          </div>}
          {embedded && <Button tone="quiet" size="sm" icon="filter_alt" className="min-h-11" aria-haspopup="dialog" onClick={() => setAdvancedOpen(true)}>Filters</Button>}
          {embedded && (debouncedQ || company || tag || folderId || targetOnly || followUpDue || repeatOnly) && <Button tone="quiet" size="sm" className="min-h-11" onClick={clearAll}>Clear filters</Button>}
        </div>

        {/* ── Bulk bar — only in selection mode, and only with a selection ─ */}
        {!embedded && selecting && selected.size > 0 && (
          /* Sticky under the mobile header (`--topbar-h`), so it stays reachable while scrolling a
             long list. It does NOT take `.sticky-bar`: that class carries `--shadow-sticky`, whose
             blur is thrown UPWARD for a bottom bar, so on a top-sticky element it is invisible and
             still spends the codebase's one shadow. A hairline underneath does the same job. */
          <div className="sticky top-[var(--topbar-h)] z-20 mb-[var(--s-3)] rule-b bg-[var(--surface)] px-[var(--s-4)] py-[var(--s-3)]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] font-semibold text-[color:var(--ink)]">
                  <span className="tnum">{selected.size}</span> selected
                </span>
                <input
                  value={bulkTag}
                  onChange={e => setBulkTag(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') void applyBulkTag('add');
                  }}
                  list="people-tag-vocabulary"
                  maxLength={40}
                  placeholder="Tag them all…"
                  aria-label="Tag for the selected people"
                  className="h-11 min-w-[160px] flex-1 r-touch bg-[var(--paper)] px-3.5 text-[13.5px] text-[color:var(--ink)] shadow-[inset_0_0_0_1px_var(--rule)] outline-none focus:shadow-[inset_0_0_0_2px_var(--accent)]"
                />
                {/* Native datalist rather than a bespoke popover: it is a one-field type-ahead, and
                    the browser's own affordance beats a hand-rolled one. */}
                <datalist id="people-tag-vocabulary">
                  {facets.tagVocabulary.map(t => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
                <Button
                  size="sm"
                  tone="primary"
                  className="min-h-11"
                  onClick={() => void applyBulkTag('add')}
                  disabled={tagging || !bulkTag.trim()}
                >
                  {tagging ? 'Working…' : 'Apply tag'}
                </Button>
                {/* Remove sits beside Apply because the two are the same gesture with the same input,
                    and a bulk tag applied by mistake to forty people needs an equally cheap undo. */}
                <Button
                  size="sm"
                  tone="quiet"
                  className="min-h-11"
                  onClick={() => void applyBulkTag('remove')}
                  disabled={tagging || !bulkTag.trim()}
                >
                  Remove tag
                </Button>
                <Button size="sm" tone="quiet" className="min-h-11" onClick={leaveSelection} disabled={tagging}>
                  Cancel
                </Button>
              </div>
          </div>
        )}

        {!embedded && selecting && selected.size === 0 && <div className={styles.selection} role="group" aria-label="People selection">
          <span>{selected.size} selected</span>
          <Button tone="quiet" size="sm" onClick={leaveSelection}>Done selecting</Button>
        </div>}
        {embedded && <p className="ty-meta mb-2">
          {resultsLoading ? 'Loading…' : error && loadedFor === requestKey ? 'People could not be loaded'
            : <><strong className="tnum text-[color:var(--ink)]">{total}</strong>{' '}{total === 1 ? 'person' : 'people'}{activeFilters ? ' match' : ''}</>}
        </p>}

        {resultsLoading && showCards ? (
          <div aria-hidden="true" className={cardStyles.collection}>
            {Array.from({ length: 6 }, (_, i) => <div key={i} className={styles.cardPlaceholder}>
              <Skeleton className="size-12 rounded-full" />
              <Skeleton className="mt-4 h-6 w-2/3" />
              <Skeleton className="mt-3 h-4 w-1/2" />
              <Skeleton className="mt-8 h-4 w-3/4" />
            </div>)}
          </div>
        ) : resultsLoading ? (
          /* Skeletons, never a spinner — and shaped like the real card (identity tile, name, meta)
             so the list does not reflow the moment the rows land. */
          <div className="rule-t">
            {[0, 1, 2, 3, 4].map(i => (
              <div key={i} className="rule-b py-[var(--s-4)]">
                <div className="flex items-start gap-3">
                  <Skeleton className="h-10 w-10 rounded-none" />
                  <div className="min-w-0 flex-1">
                    <Skeleton className="h-5 w-1/3" />
                    <Skeleton className="mt-2 h-3 w-1/2" />
                    <Skeleton className="mt-3 h-3 w-2/3" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : error && people.length === 0 ? null : people.length === 0 ? (
          activeFilters ? (
            /* Flat and ruled rather than a centred card: a radius here would be the only rounded
               container on a page of hairline rows, and the icon-over-two-lines centred block is the
               generated default this system replaces. */
            <div className="rule-y py-[var(--s-8)]">
              <h3 className="ty-row-title text-[var(--ink)]">{embedded && eventContext && !debouncedQ && !followUpDue && !repeatOnly ? 'No encounters recorded here yet' : 'Nobody matches that'}</h3>
              <p className="mt-[var(--s-2)] ty-body max-w-[52ch] text-[color:var(--ink-2)]">
                {embedded && eventContext && !debouncedQ && !followUpDue && !repeatOnly ? 'Scan someone’s card or LinkedIn QR when you meet them, and keep your conversation with this event.' : 'Try another search or clear these filters to find people you have met.'}
              </p>
              <div className="mt-[var(--s-4)] flex flex-wrap gap-2">
                {(!embedded || debouncedQ || company || tag || folderId || targetOnly || followUpDue || repeatOnly) && <Button tone="quiet" className="min-h-11" onClick={clearAll}>
                  Clear filters
                </Button>}
                {embedded && eventContext && onClearEvent && <Button tone="quiet" className="min-h-11" onClick={onClearEvent}>Search all people</Button>}
              </div>
            </div>
          ) : (
            <NoPeopleYet />
          )
        ) : (
          <>
            {/*
              A REAL LIST, so a screen reader announces "40 items" and arrow-key navigation works. It
              used to be a stack of divs each containing an `<h2>` INSIDE a `<button>` — invalid HTML
              (a button takes phrasing content only), which is also why the card below is built out of
              spans rather than headings.
            */}
            {/* Both views share pagination. Bulk actions temporarily use selectable rows. */}
            {showCards ? <CollectedCards people={people} returnTo={viewHref} encounterFor={encounterFor} /> :
            <ul aria-label="People" className={embedded ? 'rule-t' : styles.peopleList}>
              {people.map(person => (
                <li key={person._id} className="rule-b">
                  <PersonRow
                    embedded={embedded}
                    person={person}
                    eventContext={eventFor(person)}
                    returnTo={embedded ? undefined : viewHref}
                    selecting={selecting}
                    selected={selected.has(person._id)}
                    onSelect={() =>
                      setSelected(current => {
                        const next = new Set(current);
                        if (next.has(person._id)) next.delete(person._id);
                        else next.add(person._id);
                        return next;
                      })
                    }
                    open={expanded.has(person._id)}
                    onToggle={() =>
                      setExpanded(current => {
                        const next = new Set(current);
                        if (next.has(person._id)) next.delete(person._id);
                        else next.add(person._id);
                        return next;
                      })
                    }
                    onPickCompany={setCompany}
                    onPickTag={setTag}
                  />
                </li>
              ))}
            </ul>}
            {hasMore && (
              <div className="mt-4 flex justify-center">
                <Button tone="quiet" onClick={() => void loadMore()} disabled={loadingMore}>
                  {loadingMore ? 'Loading…' : `Load more (${total - people.length} left)`}
                </Button>
              </div>
            )}
          </>
        )}

      </div>

      {!embedded && <Sheet open={advancedOpen} onClose={() => setAdvancedOpen(false)} id="directory-filters" labelledBy="directory-filters-title" title="Filter people"
        footer={<div className="flex items-center justify-between gap-3">
          <Button tone="quiet" size="sm" disabled={!filterChips.length} onClick={clearFacetFilters}>Clear filters</Button>
          <Button size="sm" onClick={() => setAdvancedOpen(false)}>Show people</Button>
        </div>}>
        {!haveDirectoryFacets && resultsLoading ? <div role="status" aria-label="Loading filters"><Skeleton className="h-11 w-full" /></div> : <>
          {(facetError || error) && loadedFor === requestKey && <div className="mb-4"><Banner tone="error">{facetError ?? error!}</Banner><Button tone="quiet" size="sm" className="mt-2" onClick={() => void load()}>Try again</Button></div>}
          <fieldset className={styles.statusFilters}>
            <legend>Connections</legend>
            <div>{targetToggle}
              <FacetToggle label="Follow-ups" count={facets.followUpCount} active={followUpDue} onClick={() => setFollowUpDue(value => !value)} />
              <FacetToggle label="Met more than once" count={facets.repeatCount} active={repeatOnly} onClick={() => setRepeatOnly(value => !value)} />
            </div>
          </fieldset>
          <div className={styles.contextFilters}>
            <label>Where you met
              <select aria-label="Where you met" value={folderId ?? ''} onChange={e => setFolderId(e.target.value || null)}>
                <option value="">All event folders</option>
                {folderId && !selectedFolder && <option value={folderId}>Selected folder</option>}
                {(facets.folders ?? []).map(folder => <option key={folder.folderId} value={folder.folderId}>{folder.name} ({folder.count})</option>)}
              </select>
            </label>
            <label>Linked event
              <select aria-label="Linked event" value={eventId ?? ''} onChange={e => setEventId(e.target.value || null)}>
                <option value="">All linked events</option>
                {eventId && !facets.events?.some(event => event.eventId === eventId) && <option value={eventId}>{eventTitle ?? 'Selected event'}</option>}
                {(facets.events ?? []).map(event => <option key={event.eventId} value={event.eventId}>{event.title} ({event.count})</option>)}
              </select>
            </label>
          </div>
          {companyTagControls}
        </>}
      </Sheet>}

      {embedded && <Sheet open={advancedOpen} onClose={() => setAdvancedOpen(false)} title="Filter your people" subtitle={eventContext ? `Within ${eventContext.title}` : 'Across all your events'} labelledBy="workspace-people-filter-title"
        footer={<div className="flex flex-wrap gap-2"><Button tone="quiet" className="min-h-11" onClick={clearAll}>Clear filters</Button><Button className="min-h-11" onClick={() => setAdvancedOpen(false)}>Show people</Button></div>}>
        {resultsLoading ? <div role="status" aria-label="Loading People filters"><Skeleton className="h-11 w-full" /><Skeleton className="mt-3 h-11 w-full" /></div>
          : facetError || error ? <><Banner tone="error">{facetError ?? error!}</Banner><Button tone="quiet" className="mt-3 min-h-11" onClick={() => void load()}>Try again</Button></>
          : <div className="min-w-0"><div className="mb-4 py-1">{targetToggle}</div>{companyTagControls}{!facets.companies.length && !facets.tags.length && !facets.tagVocabulary.length && <p className="ty-meta">There are no company or tag filters in this view yet.</p>}</div>}
      </Sheet>}

      {!embedded && <MergeSheet
        open={mergeOpen && pairsFor === userId}
        pairs={pairs}
        onClose={() => {
          setMergeOpen(false);
          void loadPairs();
        }}
        onMerged={message => {
          flash(message);
          void load();
          void loadPairs();
        }}
        onDismissed={message => {
          flash(message);
          void loadPairs();
        }}
      />}
    </PeopleFrame>
  );
}

function PeopleFrame({ embedded, children }: { embedded: boolean; children: ReactNode }) {
  return embedded ? <>{children}</> : <AppShell title="People">{children}</AppShell>;
}

// The directory leads with identity and encounter context. The profile link and the
// details toggle are siblings so both work independently with a keyboard. Selection
// replaces the profile link with a toggle and uses the same portrait as its checkmark.
function IdentityTile({
  name,
  photoUrl,
  selecting,
  selected,
}: {
  name: string;
  photoUrl?: string | null;
  selecting: boolean;
  selected: boolean;
}) {
  if (selecting && selected) {
    return (
      <span
        aria-hidden="true"
        className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-[var(--accent-ink)]"
      >
        <span className="material-symbols-outlined text-[20px] leading-none">check</span>
      </span>
    );
  }
  return <PersonPortrait name={name} photoUrl={selecting ? undefined : photoUrl}
    className={selecting ? rowStyles.unselectedPortrait : rowStyles.portrait} />;
}

function PersonRow({ person, embedded, selecting, selected, onSelect, open, onToggle, onPickCompany, onPickTag, eventContext, returnTo }: {
  returnTo?: string;
  person: PersonDTO;
  embedded: boolean;
  selecting: boolean;
  selected: boolean;
  onSelect: () => void;
  open: boolean;
  onToggle: () => void;
  onPickCompany: (value: string) => void;
  onPickTag: (value: string) => void;
  eventContext?: { id: string; title: string } | null;
}) {
  const history = person.recent ?? [];
  const encounter = eventContext ? selectedEventEncounter(eventContext, history) : encounterLine(person);
  const identity = personIdentityLine(person, embedded ? person.companies : undefined);
  const note = embedded ? latestNote(history) : undefined;
  const followUp = person.nextActionAt;
  const overdue = Boolean(followUp && new Date(followUp) <= new Date());
  const recency = person.lastInteractionAt ? `Last contact ${relativeTime(person.lastInteractionAt)}` : null;
  const panelId = `${embedded ? 'workspace' : 'directory'}-details-${person._id}`;
  const hasFacets = person.companies.length > 0 || person.tags.length > 0;
  const repeat = person.eventCount > 1;
  const detailRecency = encounter.lead ? recency : null;
  const showTargetInDetails = person.isTargetCompany && Boolean(followUp);
  const showRepeatInDetails = repeat && Boolean(followUp || person.isTargetCompany);
  const hasDetails = Boolean(history.length || hasFacets || person.linkedin || detailRecency || showTargetInDetails || showRepeatInDetails);
  const showDetails = embedded ? open && history.length > 0 : open && !selecting && hasDetails;

  const followUpStatus = followUp && <span className={`pill ${overdue ? 'pill-live' : 'pill-quiet'}`}>
    {overdue ? 'Follow up now' : `Follow up ${shortDateIST(followUp)}`}
  </span>;
  const targetStatus = person.isTargetCompany && <span className="pill pill-quiet">Target company</span>;
  const repeatStatus = repeat && <span className="pill pill-quiet">Met at {person.eventCount} events</span>;
  const status = followUpStatus || targetStatus || (encounter.when && repeatStatus);

  const portrait = <IdentityTile name={person.displayName} photoUrl={person.photoUrl} selecting={selecting} selected={selected} />;
  const title = <span className={rowStyles.identity}>
    <span className="ty-row-title" title={person.displayName}>{person.displayName}</span>
    {identity && <span className={rowStyles.subtitle} id={`${panelId}-identity`} title={identity}>{identity}</span>}
  </span>;
  const summary = embedded ? <>{portrait}{title}</> : <>
    {portrait}{title}
    <span className={rowStyles.context} id={`${panelId}-context`}>
      <span className={rowStyles.encounter} title={encounter.lead ?? undefined}>{encounter.lead ?? recency ?? 'No encounter recorded yet'}</span>
      {(encounter.when || status) && <span className={rowStyles.contextMeta}>
        {encounter.when && <span className={rowStyles.date}>{encounter.when}</span>}
        {status}
      </span>}
    </span>
  </>;
  const personTargetClass = embedded ? 'flex min-h-11 min-w-0 flex-1 items-center gap-3 r-touch text-left' : rowStyles.summary;
  const personTarget = selecting
    ? <button type="button" className={personTargetClass} aria-pressed={selected} aria-label={`Select ${person.displayName}`} onClick={onSelect}>{summary}</button>
    : <Link className={personTargetClass} href={`/people/${person._id}${returnTo ? '?returnTo=' + encodeURIComponent(returnTo) : ''}`} aria-label={`Open ${person.displayName}`}
        aria-describedby={[identity && `${panelId}-identity`, !embedded && `${panelId}-context`].filter(Boolean).join(' ') || undefined}>{summary}</Link>;
  const linkedIn = person.linkedin && <a href={person.linkedin} target="_blank" rel="noopener noreferrer"
    className={rowStyles.linkedin} aria-label={`Open ${person.displayName} on LinkedIn`}>
    LinkedIn <span aria-hidden="true" className="material-symbols-outlined">open_in_new</span>
  </a>;
  const chips = hasFacets && <div className={rowStyles.chips}>
    {person.companies.map(name => <button key={name} type="button" aria-label={`Show everyone at ${name}`} onClick={() => onPickCompany(name)}>{name}</button>)}
    {person.tags.map(tag => <button key={`tag:${tag}`} type="button" aria-label={`Show everyone you tagged ${tag}`} onClick={() => onPickTag(tag)}>#{tag}</button>)}
  </div>;
  const activity = history.length > 0 && <ul className={rowStyles.activity} aria-label="Recent history">
    {history.map(item => <li key={item._id}>
      <span aria-hidden="true" className="material-symbols-outlined">{INTERACTION_ICON[item.kind]}</span>
      <span>
        <strong>{INTERACTION_LABEL[item.kind]}</strong>
        {item.eventId && <> at {item.eventTitle ?? item.context?.label ?? 'an event we no longer have'}</>}
        {item.note && <> — {item.note}</>}
        {' · '}{shortDateIST(item.at)}
      </span>
    </li>)}
  </ul>;

  if (embedded) return <div className="border-l-2 border-transparent py-4 pl-3">
    <div className="flex items-center gap-3">{personTarget}{!selecting && linkedIn}</div>
    <div className="mt-2 flex flex-wrap items-center gap-2 ty-meta">
      <span>{encounter.lead ?? 'No encounter recorded yet'}{encounter.when && <> · {encounter.when}</>}</span>
      {repeatStatus}{targetStatus}{followUpStatus}
    </div>
    {note && <p className="mt-2 line-clamp-2 max-w-[72ch] border-l-2 border-[var(--rule)] pl-2.5 text-[13px] text-[color:var(--ink-2)]">{note}</p>}
    {hasFacets && <div className="mt-2">{chips}</div>}
    <div className="rule-t mt-3 flex flex-wrap items-center gap-x-3 pt-1.5 ty-meta">
      <span title={person.lastInteractionAt ? dayHeading(person.lastInteractionAt) : undefined}>{recency ?? 'No contact recorded yet'}</span>
      {history.length > 0 && <button type="button" className={rowStyles.disclosure} aria-controls={panelId}
        aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} the history with ${person.displayName}`} onClick={onToggle}>
        {open ? 'Hide history' : eventContext ? 'History across events' : 'History'}
        <span aria-hidden="true" className="material-symbols-outlined">expand_more</span>
      </button>}
    </div>
    {history.length > 0 && <div id={panelId} hidden={!showDetails}>{showDetails && activity}</div>}
  </div>;

  return <div className={rowStyles.row} data-selected={selected && selecting ? true : undefined}>
    <div className={rowStyles.summaryBar}>
      {personTarget}
      {hasDetails && !selecting && <button type="button" className={rowStyles.disclosure} onClick={onToggle}
        aria-label={`${open ? 'Hide' : 'Show'} details for ${person.displayName}`} aria-controls={panelId} aria-expanded={open}>
        <span className={rowStyles.disclosureLabel}>Details</span>
        <span aria-hidden="true" className="material-symbols-outlined">expand_more</span>
      </button>}
    </div>
    {hasDetails && !selecting && <div id={panelId} className={rowStyles.details} hidden={!showDetails}>
      {showDetails && <>
      <div className={rowStyles.detailMeta}>
        {detailRecency && <span title={person.lastInteractionAt ? dayHeading(person.lastInteractionAt) : undefined}>{detailRecency}</span>}
        {showTargetInDetails && targetStatus}
        {showRepeatInDetails && repeatStatus}
        {linkedIn}
      </div>
      {chips}{activity}
      </>}
    </div>}
  </div>;
}

/**
 * WHERE AND WHEN YOU MET THEM — the card's headline fact, and the reason it is a function.
 *
 * It has to degrade honestly through four states, each of which really happens:
 *
 *   · The event is known           → "Met at IndiaFOSS 2026" + its date.
 *   · The event id DANGLES         → `pruneStale()` deletes events 7 days past without touching their
 *                                    references, so this is normal rather than corruption. Say so.
 *   · There is no event on any of the three most recent interactions, but `eventCount` says there were
 *                                    events → name the COUNT. `recent` is capped server-side at
 *                                    `RECENT_INTERACTIONS`, so an older `met` row is simply not on hand;
 *                                    claiming "not at an event" there would be a confident falsehood.
 *   · Nothing at all               → a Contact captured before the spine has no `met` row until the
 *                                    backfill runs. "No encounter recorded yet" is the truth.
 */
function encounterLine(person: PersonDTO): { lead: string | null; when: string | null } {
  const history = person.recent ?? [];
  const met = history.find(item => item.kind === 'met' && (item.eventId || item.context))
    ?? history.find(item => item.eventId) ?? history.find(item => item.kind === 'met');

  if (met?.eventId) {
    return {
      lead: `Met at ${met.eventTitle ?? met.context?.label ?? 'an event we no longer have'}`,
      when: shortDateIST(met.eventStartAt ?? met.at),
    };
  }
  if (met?.context) return { lead: met.context.withoutEvent ? 'No event recorded' : `Met at ${met.context.label}`, when: shortDateIST(met.at) };
  if (met) return { lead: 'Met in person', when: shortDateIST(met.at) };

  const intake = history.find(item => item.kind === 'intake');
  if (intake) return { lead: 'Added themselves', when: shortDateIST(intake.at) };

  if (person.eventCount > 0) {
    return {
      lead: `Met at ${person.eventCount} ${person.eventCount === 1 ? 'event' : 'events'}`,
      when: null,
    };
  }
  return { lead: null, when: null };
}

/** The most recent thing the user actually wrote. Undefined is the common case, and renders nothing. */
function latestNote(history: InteractionDTO[]): string | undefined {
  for (const item of history) {
    const note = (item.note ?? '').trim();
    if (note) return note;
  }
  return undefined;
}

function NoPeopleYet() {
  return (
    <div className="rule-y py-[var(--s-8)]">
      <h3 className="ty-section text-[var(--ink)]">Nobody here yet</h3>
      <p className="mt-2 max-w-[52ch] ty-body text-[color:var(--ink-2)]">
        Scan a LinkedIn QR code or business card at your next event to save the person here.
      </p>
    </div>
  );
}
