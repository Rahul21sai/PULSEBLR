'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { Button, ButtonLink, Skeleton } from '../ui';
import WorkspaceCapture from './WorkspaceCapture';
import { selectWorkspaceNextAction, type WorkspaceActionPerson, type WorkspaceNextAction as NextAction } from '@/lib/people/workspace-next-action';

interface NextActionState {
  key: string;
  action?: NextAction;
  failed?: boolean;
}

export default function WorkspaceNextAction({ eventContext, returnTo }: {
  eventContext?: { id: string; title: string } | null;
  returnTo: string;
}) {
  const { data: session, status } = useSession();
  const userId = session?.user?.id ?? null;
  const eventId = eventContext?.id ?? null;
  const key = JSON.stringify([userId, eventId]);
  const [state, setState] = useState<NextActionState | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (status !== 'authenticated' || !userId) return;
    const controller = new AbortController();
    let current = true;
    const timeout = setTimeout(() => controller.abort(), 30000);
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const params = new URLSearchParams({ limit: '1', followUpDue: 'true', sort: 'followUp' });
          if (eventId) params.set('eventId', eventId);
          const followUpResponse = await fetch(`/api/people?${params}`, { cache: 'no-store', signal: controller.signal });
          if (!followUpResponse.ok) throw new Error();
          const followUps = await followUpResponse.json() as { people?: WorkspaceActionPerson[] };
          const followUp = followUps.people?.[0] ?? null;
          let action = selectWorkspaceNextAction(followUp, null, null, Date.now());
          if (!action) {
            params.delete('followUpDue');
            params.set('sort', 'recent');
            const recentResponse = await fetch(`/api/people?${params}`, { cache: 'no-store', signal: controller.signal });
            if (!recentResponse.ok) throw new Error();
            const recent = await recentResponse.json() as { people?: WorkspaceActionPerson[]; total?: number };
            action = selectWorkspaceNextAction(followUp, recent.people?.[0] ?? null, typeof recent.total === 'number' ? recent.total : null, Date.now());
          }
          if (!action) throw new Error();
          if (current && !controller.signal.aborted) setState({ key, action });
        } catch {
          if (current) setState({ key, failed: true });
        } finally {
          clearTimeout(timeout);
        }
      })();
    }, 0);
    return () => { current = false; clearTimeout(timer); clearTimeout(timeout); controller.abort(); };
  }, [status, userId, eventId, key, attempt]);

  if (status !== 'authenticated' || !userId) return null;
  const result = state?.key === key ? state : null;
  return <div className="rule-y mb-4 min-w-0 py-3" aria-label="Your next action">
    {!result ? <div role="status" aria-label="Finding your next action"><Skeleton className="h-4 w-2/3" /><Skeleton className="mt-2 h-4 w-1/2" /></div>
      : result.failed ? <div className="flex flex-wrap items-center justify-between gap-2"><p className="ty-meta">Could not load your next action.</p><Button tone="quiet" size="sm" className="min-h-11" onClick={() => { setState(null); setAttempt(value => value + 1); }}>Try again</Button></div>
      : result.action?.kind === 'capture' ? <div className="flex flex-wrap items-center justify-between gap-2"><p className="ty-meta min-w-0 flex-1">Keep your next conversation here.</p><WorkspaceCapture key={`${userId}:${eventId ?? 'all'}`} eventContext={eventContext} returnTo={returnTo} label="Capture a person" tone="quiet" className="min-h-11" /></div>
      : result.action && <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1"><p className="ty-meta">{result.action.kind === 'overdue' ? 'A follow-up is waiting' : 'Pick up the conversation'}</p><p className="truncate text-[14px] font-semibold text-[var(--ink)]" title={result.action.person.displayName}>{result.action.person.displayName}</p></div>
        <ButtonLink href={`/people/${result.action.person._id}`} size="sm" tone="quiet" className="min-h-11">{result.action.kind === 'overdue' ? 'Follow up' : 'View person'}</ButtonLink>
      </div>}
  </div>;
}
