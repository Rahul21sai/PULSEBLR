#!/usr/bin/env tsx
/**
 * READ-ONLY ICA tagging test. Isolates the ICA provider (unsets NVIDIA/Anthropic
 * for this process only) and runs a sample event through the REAL tagEventsWithReport
 * cascade, so it exercises the actual code path — including the temperature retry.
 * No DB writes. Proves whether the ICA_MODEL in the environment actually tags events.
 *
 * Usage: npx tsx scripts/test-ica.ts
 */
import './load-env';

async function main() {
  if (!process.env.ICA_API_KEY || !process.env.ICA_BASE_URL || !process.env.ICA_MODEL) {
    console.error('Set ICA_API_KEY, ICA_BASE_URL and ICA_MODEL for this run.');
    process.exit(1);
  }

  const endpoint = new URL(process.env.ICA_BASE_URL);
  if (endpoint.protocol !== 'https:' || endpoint.search || endpoint.hash ||
      endpoint.username || endpoint.password || /\/chat\/completions\/?$/.test(endpoint.pathname)) {
    console.error('Use the HTTPS ICA chat-models base URL without credentials, query parameters or /chat/completions.');
    process.exitCode = 1;
    return;
  }
  if (/^Bearer\s|\s/.test(process.env.ICA_API_KEY)) {
    console.error('Set ICA_API_KEY to the raw API key without a prefix or whitespace.');
    process.exitCode = 1;
    return;
  }

  // Isolate ICA: drop the other providers so the cascade can't mask an ICA
  // failure by silently falling through to NVIDIA/Anthropic/keyword tagging.
  delete process.env.NVIDIA_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;

  const { tagEventsWithReport } = await import('../lib/llm/tagger');
  const { llmTagged } = await tagEventsWithReport([{
    title: 'GenAI Builders Meetup Bangalore',
    description: 'Hands-on LLM and RAG workshop with networking afterwards.',
    venue: 'Indiranagar, Bengaluru',
  }]);

  if (llmTagged !== 1) {
    console.error('ICA check failed. Check the key, base URL and model access for the same environment.');
    process.exitCode = 1;
    return;
  }
  console.log('ICA verified with one sample event.');
}

main().catch(() => {
  console.error('ICA verification could not run.');
  process.exitCode = 1;
});
