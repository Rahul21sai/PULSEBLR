#!/usr/bin/env tsx
/** Check the real scraper cascade without DB access or logging any credentials. */
import './load-env';
import { tagEventsWithReport } from '../lib/llm/tagger';

async function main() {
  const started = Date.now();
  const { summary } = await tagEventsWithReport([
    {
      title: 'Bangalore Kubernetes Meetup #42',
      description: 'Deep dive into cluster autoscaling and eBPF observability. Pizza after the talks.',
      venue: 'Ecospace, Outer Ring Road',
    },
    {
      title: 'Fred again.. live in Bengaluru',
      description: 'An electronic music night at Phoenix Marketcity.',
      venue: 'Phoenix Marketcity, Whitefield',
    },
  ]);
  console.log(`Tagger end-to-end: ${Date.now() - started}ms`);
  for (const name of ['Claude gateway', 'NVIDIA NIM', 'Anthropic']) {
    const count = summary.providers[name];
    const status = count === undefined ? 'not configured or disabled' : count + ' classifications';
    console.log(name + ' — ' + status + (summary.errors[name] ? ', ' + summary.errors[name] : ''));
  }
  if (summary.gatewayFallback) console.warn('Claude gateway used a same-tier fallback. Check CLAUDE_GATEWAY_MODEL.');
  if (summary.llm !== summary.total) {
    console.error('At least one event only received keyword tags. Use scripts/test-claude.ts to isolate Claude gateway.');
    process.exitCode = 1;
  }
}

main().catch(() => {
  console.error('Provider diagnostics could not run.');
  process.exitCode = 1;
});
