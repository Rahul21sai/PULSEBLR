'use client';

import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { Suspense, useEffect, useRef, useState } from 'react';
import { safeCallbackUrl } from '@/lib/auth-callback-url';
import { claimSave, discardSave, saveToTracker } from '@/lib/tracker/save-intent';
import { announceTrackerSave } from '../components/TrackerSaveNotice';

function CompleteSave() {
  const params = useSearchParams();
  const router = useRouter();
  const nonce = params.get('intent') || '';
  const returnTo = safeCallbackUrl(params.get('returnTo'));
  const { data: session, status } = useSession();
  const owner = session?.user?.id;
  const [result, setResult] = useState<'retry' | 'expired' | 'unavailable' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const flight = useRef<{ key: string; promise: ReturnType<typeof saveToTracker> } | null>(null);

  useEffect(() => {
    if (status === 'loading') return;
    let active = true;
    async function finish() {
      try {
        if (!owner) {
          discardSave(nonce);
          setResult('expired');
          return;
        }
        const intent = claimSave(nonce, returnTo, owner);
        if (!intent) { setResult('expired'); return; }
        // Strict Mode remounts effects. Several views can also refer to the same event.
        // Share this attempt; the tracker additionally enforces a unique owner/event pair.
        const key = JSON.stringify([nonce, owner, attempt]);
        if (flight.current?.key !== key) {
          flight.current = { key, promise: saveToTracker(intent.eventId, owner) };
        }
        const outcome = await flight.current.promise;
        if (!active) return;
        if (outcome === 'error') { setResult('retry'); return; }
        discardSave(nonce);
        if (outcome !== 'saved') {
          setResult(outcome === 'unavailable' ? 'unavailable' : 'expired');
          return;
        }
        announceTrackerSave(owner, intent.eventId);
        // Bust the App Router cache so a prefetched detail page also receives its saved tracker state.
        router.replace(returnTo);
        router.refresh();
      } catch {
        if (active) setResult('retry');
      }
    }
    void finish();
    return () => { active = false; };
  }, [attempt, nonce, owner, returnTo, router, status]);

  return (
    <main className="mx-auto max-w-lg px-5 py-16">
      <div role="status" aria-live="polite">
        <h1 className="t-head">{!result ? 'Saving to Tracker…' : result === 'retry' ? 'Could not finish saving' :
        result === 'unavailable' ? 'This event is no longer available' : 'This save request has expired'}</h1>
      </div>
      {result && (
        <div className="mt-4 flex flex-wrap items-center gap-4">
          {result === 'retry' && (
            <button type="button" className="r-touch min-h-11 bg-[var(--accent)] px-4 font-semibold text-[var(--accent-ink)]"
              onClick={() => { setResult(null); setAttempt(value => value + 1); }}>Try again</button>
          )}
          <Link className="inline-flex min-h-11 items-center font-semibold text-[var(--accent)]" href={returnTo}
            onClick={() => { try { discardSave(nonce); } catch { /* Storage can be disabled. */ } }}>
            Return to browsing
          </Link>
        </div>
      )}
    </main>
  );
}

export default function CompleteSavePage() {
  return <Suspense fallback={<p className="p-5" role="status">Saving to Tracker…</p>}><CompleteSave /></Suspense>;
}
