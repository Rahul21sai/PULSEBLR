import { readFileSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { load } from 'js-yaml';
import { expect, it, vi } from 'vitest';
import { POST } from '@/app/api/scrape/route';

const { run } = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('@/lib/api-auth', () => ({ requireAdmin: async () => ({ userId: 'fixture' }) }));
vi.mock('@/lib/scrapers/pipeline', () => ({ runPipeline: run }));

it('includes failed event writes in the admin error count without exposing error details', async () => {
  run.mockResolvedValueOnce({
    errors: ['source error'], sources: [],
    ingestion: { errors: 2, errorDetails: ['private detail'], inserted: 0 },
  });
  const response = await POST(new NextRequest('https://pulseblr.example/api/scrape', {
    method: 'POST', body: JSON.stringify({ fast: true, prune: false }),
  }));
  const report = await response.json();
  expect(report.errorCount).toBe(3);
  expect(JSON.stringify(report)).not.toContain('private detail');
  expect(run).toHaveBeenCalledWith(expect.objectContaining({ prune: false, includeEventbrite: false }));
});

it('shows the actual manual workflow choices in the admin instructions', () => {
  const workflow = load(readFileSync('.github/workflows/daily-scrape.yml', 'utf8')) as {
    on: { workflow_dispatch: { inputs: Record<string, { description: string }> } };
  };
  const panel = readFileSync('app/admin/AdminDashboard.tsx', 'utf8');
  for (const key of ['verify_claude', 'dry_run', 'communities_only']) {
    expect(panel).toContain(workflow.on.workflow_dispatch.inputs[key].description);
  }
});
