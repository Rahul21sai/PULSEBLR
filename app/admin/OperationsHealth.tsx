'use client';

import { useEffect, useState } from 'react';
import { scheduledJobs, type JobKey, type Operations, type WorkflowRun } from '@/lib/admin/operations';
import { failureLead, fetchJson, toRemote, type Remote } from '@/lib/fetch-result';
import { shortDateIST, timeIST } from '@/lib/format';
import { Skeleton } from '../components/ui';
import { Panel } from './AdminUI';
import styles from './admin-dashboard.module.css';

function RunRow({ job, run, asOf }: { job: JobKey; run: WorkflowRun; asOf: string }) {
  const { name, schedule } = scheduledJobs[job];
  const stale = run.time && Date.parse(asOf) - Date.parse(run.time) >= 36 * 3600_000;
  return <li className="border-t border-[var(--rule)]">
    <a href={run.href} target="_blank" rel="noopener noreferrer"
      className="group flex min-h-16 items-center gap-2 py-2">
      <span className="min-w-0">
        <span className="block text-[14px] font-semibold text-[var(--ink)] group-hover:underline">{name}</span>
        <span className="mt-0.5 block text-[12px] text-[var(--ink-2)]">Daily at {schedule}</span>
      </span>
      <span className="ml-auto min-w-0 text-right">
        <span className={styles.jobState} data-state={run.state}>{run.label}</span>
        {run.time && <time dateTime={run.time} className="mt-0.5 block text-[12px] text-[var(--ink-2)]">{shortDateIST(run.time)} · {timeIST(run.time)} IST</time>}
        {stale && <span className="block text-[12px] text-[var(--live)]">Last run over 36h ago</span>}
      </span>
      <span className="material-symbols-outlined shrink-0 text-[16px] text-[var(--accent)]" aria-hidden="true">open_in_new</span>
      <span className="sr-only">Open on GitHub in a new tab</span>
    </a>
  </li>;
}

export default function OperationsHealth({ refreshKey = 0 }: { refreshKey?: number }) {
  const [result, setResult] = useState<{ key: number; response: Remote<Operations> } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void fetchJson<Operations>('/api/admin/operations', { cache: 'no-store', signal: controller.signal }).then(outcome => {
      const response = toRemote(outcome, data => data.jobs?.scrape && data.jobs.digest ? data : undefined);
      if (response && !controller.signal.aborted) setResult({ key: refreshKey, response });
    });
    return () => controller.abort();
  }, [refreshKey]);
  const response = result?.key === refreshKey ? result.response : null;
  const data = response?.status === 'ready' ? response.data : null;
  return <Panel title="Scheduled jobs" subtitle={data && 'Checked ' + timeIST(data.asOf) + ' IST'}>
    {data ? <>
      <ul aria-label="Latest scheduled runs">
        <RunRow job="scrape" run={data.jobs.scrape} asOf={data.asOf} />
        <RunRow job="digest" run={data.jobs.digest} asOf={data.asOf} />
      </ul>
      <div className="border-t border-[var(--rule)] pt-3">
        <h3 className="text-[13px] font-semibold text-[var(--ink)]">Today’s digest emails <span className="font-normal text-[var(--ink-2)]">(IST)</span></h3>
        {data.digestToday ? <dl className="mt-2 grid grid-cols-[2fr_1fr_1fr] gap-2">
          {([['Provider accepted', data.digestToday.accepted], ['Failed', data.digestToday.failed], ['Pending', data.digestToday.pending]] as const)
            .map(([label, count]) => <div key={label}>
              <dt className="text-[12px] text-[var(--ink-2)]">{label}</dt>
              <dd className={`tnum text-[16px] font-semibold ${label === 'Failed' && count > 0 ? 'text-[var(--live)]' : 'text-[var(--ink)]'}`}>{count.toLocaleString('en-IN')}</dd>
            </div>)}
        </dl> : <p className="ty-meta mt-2">Email counts are unavailable.</p>}
      </div>
    </> : response?.status === 'failed' ? <p role="status" className="ty-meta">
      {failureLead(response.failure)} Use Refresh to check the jobs again.
    </p> : <div role="status" aria-label="Loading scheduled jobs"><Skeleton className="h-12 w-full" /><Skeleton className="mt-2 h-12 w-full" /></div>}
  </Panel>;
}
