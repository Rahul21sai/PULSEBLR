import { describe, expect, it } from 'vitest';
import { readWorkflowRun } from '@/lib/admin/operations';

const base = { id: 1357, status: 'completed', created_at: '2026-11-29T00:47:00Z' };
const payload = (extra: Record<string, unknown>) => ({ workflow_runs: [{ ...base, ...extra }] });

describe('admin scheduled job reporting', () => {
  it('distinguishes no scheduled runs from unavailable data', () => {
    expect(readWorkflowRun('scrape', { workflow_runs: [] }).state).toBe('none');
    expect(readWorkflowRun('scrape', null).state).toBe('unavailable');
    expect(readWorkflowRun('digest', payload({ created_at: '' })).time).toBeNull();
  });

  it('shows a running job before interpreting its conclusion', () => {
    expect(readWorkflowRun('scrape', payload({ status: 'in_progress', conclusion: null }))).toMatchObject({
      state: 'active', label: 'Running', time: base.created_at,
    });
  });

  it('retains distinct failed, successful and skipped outcomes', () => {
    for (const [conclusion, state] of [['failure', 'problem'], ['cancelled', 'problem'], ['success', 'ok'], ['skipped', 'neutral']]) {
      expect(readWorkflowRun('digest', payload({ conclusion })).state).toBe(state);
    }
  });

  it('builds links only from a valid numeric run id and fixed repository', () => {
    expect(readWorkflowRun('scrape', payload({ conclusion: 'success', html_url: 'https://example.com' })).href)
      .toBe('https://github.com/Rahul21sai/PULSEBLR/actions/runs/1357');
    expect(readWorkflowRun('scrape', payload({ id: 'invalid' }))).toMatchObject({
      state: 'unavailable', href: 'https://github.com/Rahul21sai/PULSEBLR/actions/workflows/daily-scrape.yml',
    });
  });
});
