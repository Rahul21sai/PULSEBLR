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
import { checkIcaCatalogue } from '../lib/llm/ica-catalogue';
import { appendFileSync } from 'node:fs';

function report(line: string) {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + '\n\n');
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
      const check = await checkIcaCatalogue(
        process.env.ICA_BASE_URL.trim(), process.env.ICA_API_KEY.trim(), process.env.ICA_MODEL.trim()
      );
      if (check.listed === false) {
        report('The configured model is missing from this ICA catalogue. Check ICA_MODEL for this environment.');
        if (!check.alternative) report('No supported replacement on the same model tier was found.');
      } else if (check.listed) report('The configured model appears in the ICA catalogue.');
      else report('ICA catalogue check was inconclusive' + (check.status ? ' (HTTP ' + check.status + ')' : '') + '.');
    }
    process.exitCode = 1;
    return;
  }
  report(summary.icaFallback
    ? 'ICA verified with one sample on a same-tier fallback. Update ICA_MODEL to a listed model.'
    : 'ICA verified with one sample on the configured model. No database access.');
}

main().catch(() => {
  console.error('ICA verification could not run.');
  process.exitCode = 1;
});
