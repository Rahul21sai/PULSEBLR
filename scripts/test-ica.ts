#!/usr/bin/env tsx
/**
 * READ-ONLY ICA tagging test. Isolates the ICA provider (unsets NVIDIA/Anthropic
 * for this process only) and runs a sample event through the REAL tagEventsWithReport
 * cascade, so it exercises the same request shape as the scraper.
 * No DB writes. Proves whether the ICA_MODEL in the environment actually tags events.
 *
 * Usage: npx tsx scripts/test-ica.ts
 */
import './load-env';
import { appendFileSync } from 'node:fs';

function report(line: string) {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + '\n\n');
}

// A catalogue match alone cannot prove chat access. Only use this to narrow
// down a failed sample, without printing keys, endpoint, models or response text.
async function checkCatalogue(base: URL, key: string, model: string) {
  try {
    const url = new URL(base);
    url.pathname = url.pathname.replace(/\/+$/, '') + '/models';
    const response = await fetch(url, {
      headers: { Authorization: 'Bearer ' + key }, redirect: 'error', signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return report('ICA model catalogue returned HTTP ' + response.status + '.');
    const body = await response.json();
    if (Array.isArray(body?.data) && body.data.some((row: { id?: string }) => typeof row?.id === 'string')) {
      const found = body.data.some((row: { id?: string }) => row?.id === model);
      return report(found ? 'The configured model appears in the ICA catalogue.'
        : 'The ICA catalogue does not list the configured model. Check ICA_MODEL for this environment.');
    }
  } catch { /* The original tagging failure is still the primary signal. */ }
  report('ICA catalogue check was inconclusive.');
}

async function main() {
  if (!process.env.ICA_API_KEY?.trim() || !process.env.ICA_BASE_URL?.trim() || !process.env.ICA_MODEL?.trim()) {
    console.error('Set ICA_API_KEY, ICA_BASE_URL and ICA_MODEL for this run.');
    process.exit(1);
  }

  const endpoint = new URL(process.env.ICA_BASE_URL);
  report('## IBM ICA verification');
  if (endpoint.protocol !== 'https:' || endpoint.search || endpoint.hash ||
      endpoint.username || endpoint.password || /\/chat\/completions\/?$/.test(endpoint.pathname)) {
    console.error('Use the HTTPS ICA chat-models base URL without credentials, query parameters or /chat/completions.');
    process.exitCode = 1;
    return;
  }
  if (/\s/.test(process.env.ICA_API_KEY.trim())) {
    console.error('Set ICA_API_KEY to the raw API key without a prefix or whitespace.');
    process.exitCode = 1;
    return;
  }

  // Isolate ICA: drop the other providers so the cascade can't mask an ICA
  // failure by silently falling through to NVIDIA/Anthropic/keyword tagging.
  delete process.env.NVIDIA_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;

  const { tagEventsWithReport } = await import('../lib/llm/tagger');
  const { llmTagged, summary } = await tagEventsWithReport([{
    title: 'GenAI Builders Meetup Bangalore',
    description: 'Hands-on LLM and RAG workshop with networking afterwards.',
    venue: 'Indiranagar, Bengaluru',
  }]);

  if (llmTagged !== 1 || summary.providers['IBM ICA'] !== 1) {
    const reason = summary.errors['IBM ICA'] || 'no usable classification';
    report('ICA failed to classify the sample. Reason — ' + reason + '.');
    if (endpoint.hostname === 'api.nextgen-beta.ica.ibm.com') {
      report('The legacy beta endpoint is configured. Confirm the key and base URL belong to the same environment.');
    }
    if (/HTTP (400|404|410)/.test(reason) && !/rate limited|credentials/.test(reason)) {
      await checkCatalogue(endpoint, process.env.ICA_API_KEY.trim(), process.env.ICA_MODEL.trim());
    }
    process.exitCode = 1;
    return;
  }
  report('ICA verified with one sample event. No database access.');
}

main().catch(() => {
  console.error('ICA verification could not run.');
  process.exitCode = 1;
});
