const ACTIONS = 'https://github.com/Rahul21sai/PULSEBLR/actions';

export const scheduledJobs = {
  scrape: { name: 'Event scraper', file: 'daily-scrape.yml', schedule: '06:17 IST' },
  digest: { name: 'Email digest', file: 'daily-digest.yml', schedule: '08:00 IST' },
} as const;

export type JobKey = keyof typeof scheduledJobs;
export type WorkflowRun = {
  state: 'ok' | 'active' | 'problem' | 'neutral' | 'none' | 'unavailable';
  label: string;
  time: string | null;
  href: string;
};

export type Operations = {
  jobs: Record<JobKey, WorkflowRun>;
  digestToday: { accepted: number; failed: number; pending: number } | null;
  asOf: string;
};

const completion: Record<string, [WorkflowRun['state'], string]> = {
  success: ['ok', 'Succeeded'],
  failure: ['problem', 'Failed'],
  timed_out: ['problem', 'Timed out'],
  cancelled: ['problem', 'Cancelled'],
  action_required: ['problem', 'Action required'],
  startup_failure: ['problem', 'Could not start'],
  skipped: ['neutral', 'Skipped'],
  neutral: ['neutral', 'Finished'],
  stale: ['problem', 'Expired'],
};

// Build links from a known workflow or numeric run id, independent of response URLs.
export function readWorkflowRun(key: JobKey, payload: unknown): WorkflowRun {
  const fallback = {
    href: `${ACTIONS}/workflows/${scheduledJobs[key].file}`,
    time: null,
  };
  const unavailable: WorkflowRun = { ...fallback, state: 'unavailable', label: 'Status unavailable' };
  if (!payload || typeof payload !== 'object' || !('workflow_runs' in payload) || !Array.isArray(payload.workflow_runs)) return unavailable;
  if (payload.workflow_runs.length === 0) return { ...fallback, state: 'none', label: 'No scheduled runs' };
  const run = payload.workflow_runs[0];
  if (!run || !Number.isSafeInteger(run.id) || run.id < 1 || typeof run.created_at !== 'string' ||
      !Number.isFinite(Date.parse(run.created_at)) || typeof run.status !== 'string') return unavailable;
  const link = { time: run.created_at, href: `${ACTIONS}/runs/${run.id}` };
  if (run.status === 'completed') {
    const result = Object.hasOwn(completion, run.conclusion) ? completion[run.conclusion] : ['neutral', 'Finished'] as const;
    return { ...link, state: result[0], label: result[1] };
  }
  if (run.status === 'in_progress') return { ...link, state: 'active', label: 'Running' };
  if (['queued', 'waiting', 'requested', 'pending'].includes(run.status)) return { ...link, state: 'active', label: 'Waiting' };
  return { ...link, state: 'unavailable', label: 'Status unavailable' };
}
