#!/usr/bin/env tsx
/**
 * READ-ONLY Claude gateway tagging test. Isolates the Claude gateway (unsets NVIDIA/Anthropic
 * for this process only) and runs a sample event through the REAL tagEventsWithReport
 * cascade, so it exercises the same request shape as the scraper.
 * No DB writes. Distinguishes the configured model from a same-tier replacement.
 *
 * Usage: npx tsx scripts/test-claude.ts [--batch]
 */
import './load-env';
import { claudeGatewayConfig } from '../lib/llm/claude-gateway';
import { checkGatewayCatalogue } from '../lib/llm/claude-catalogue';
import { appendFileSync } from 'node:fs';

function report(line: string) {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + '\n\n');
}

async function main() {
  const { apiKey, baseUrl, model } = claudeGatewayConfig();
  if (!apiKey || !baseUrl || !model) {
    console.error('Set CLAUDE_GATEWAY_API_KEY, CLAUDE_GATEWAY_BASE_URL and CLAUDE_GATEWAY_MODEL for this run.');
    process.exit(1);
  }

  const endpoint = new URL(baseUrl);
  report('## Claude gateway verification');
  if (endpoint.protocol !== 'https:' || endpoint.search || endpoint.hash ||
      endpoint.username || endpoint.password || /\/chat\/completions\/?$/.test(endpoint.pathname)) {
    console.error('Use the HTTPS Claude gateway chat-models base URL without credentials, query parameters or /chat/completions.');
    process.exitCode = 1;
    return;
  }
  if (/\s/.test(apiKey)) {
    console.error('Set CLAUDE_GATEWAY_API_KEY to the raw API key without a prefix or whitespace.');
    process.exitCode = 1;
    return;
  }

  // Isolate Claude gateway: drop the other providers so the cascade can't mask a Claude gateway
  // failure by silently falling through to NVIDIA/Anthropic/keyword tagging.
  delete process.env.NVIDIA_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;

  const { tagEventsWithReport } = await import('../lib/llm/tagger');
  const { readReviewedEvents } = await import('../lib/scrapers/adapters/reviewed-events');
  // The fixture comes from reviewed public entries only. A fixed lower date
  // keeps a batch check meaningful after the last listed edition ends.
  const inputs = process.argv.includes('--batch')
    ? readReviewedEvents(undefined, new Date(0)).events.slice(0, 15)
        .map(({ title, description, venue }) => ({ title, description, venue }))
    : [{
      title: 'GenAI Builders Meetup Bangalore',
      description: 'Hands-on LLM and RAG workshop with networking afterwards.',
      venue: 'Indiranagar, Bengaluru',
    }];
  if (!inputs.length) throw new Error('No reviewed events available');
  const { llmTagged, summary } = await tagEventsWithReport(inputs);
  report(`${llmTagged}/${inputs.length} events tagged by Claude gateway. ${summary.keywords} by keywords. No database access.`);

  if (llmTagged !== inputs.length || summary.providers['Claude gateway'] !== inputs.length) {
    const reason = summary.errors['Claude gateway'] || 'incomplete classification';
    report('Claude gateway did not classify every sample. Reason — ' + reason + '.');
    if (/(?:^|[.-])beta(?:[.-]|$)/i.test(endpoint.hostname)) {
      report('The legacy beta endpoint is configured. Confirm the key and base URL belong to the same environment.');
    }
    if (/HTTP (400|404|410)/.test(reason) && !/rate limited|credentials/.test(reason)) {
      const check = await checkGatewayCatalogue(
        baseUrl, apiKey, model
      );
      if (check.listed === false) {
        report('The configured model is missing from this Claude gateway catalogue. Check CLAUDE_GATEWAY_MODEL for this environment.');
        if (!check.alternative) report('No supported replacement on the same model tier was found.');
      } else if (check.listed) report('The configured model appears in the Claude gateway catalogue.');
      else report('Claude gateway catalogue check was inconclusive' + (check.status ? ' (HTTP ' + check.status + ')' : '') + '.');
    }
    process.exitCode = 1;
    return;
  }
  if (!summary.gatewayFallback && /^(?:anthropic\/)?claude-sonnet-5[-.]5(?:-20\d{6})?$/.test(model)) {
    report('Verified the public Claude Sonnet 5.5 model label.');
  }
  report(summary.gatewayFallback
    ? 'Claude gateway verified on a same-tier fallback. Update CLAUDE_GATEWAY_MODEL to a listed model.'
    : 'Claude gateway verified on the configured model.');
  if (process.argv.includes('--batch')) {
    // The same opt-in parser as the authenticated route, with a synthetic
    // public question. No account, transcript or MongoDB access.
    const { interpretEventQuestion } = await import('../lib/events/event-chat-ai');
    const search = await interpretEventQuestion('Find free in-person AI events',
      'public-diagnostic', new Date(), new AbortController().signal);
    if (search.mode !== 'claude' || search.intent?.topic !== 'AI/ML' ||
        search.intent.format !== 'offline' || search.intent.free !== true) {
      report('Ask Pulse did not return the expected filters for the public sample.');
      process.exitCode = 1;
    } else report('Ask Pulse verified the public search filters through the Claude gateway.');
  }
}

main().catch(() => {
  console.error('Claude gateway verification could not run.');
  process.exitCode = 1;
});
