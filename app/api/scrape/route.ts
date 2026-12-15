import { NextRequest, NextResponse } from 'next/server';
import { runPipeline, PipelineOptions } from '@/lib/scrapers/pipeline';
import { requireAdmin } from '@/lib/api-auth';
import { errorLogLine } from '@/lib/http/errors';

/**
 * POST /api/scrape — trigger a scraper run. ADMIN ONLY.
 *
 * Body (all optional): { fast?: boolean, skipLlm?: boolean, prune?: boolean }
 *
 * A full run fans out to hundreds of upstream requests and does batched LLM
 * tagging, so it takes minutes. `fast: true` skips the Eventbrite crawl and the
 * company-page sweep and shrinks the enrichment budgets, which is what the UI
 * button should use; the scheduled workflow runs the full pipeline via
 * `npm run scrape` where there is no request timeout at all.
 *
 * ADMIN, not merely signed-in, for three reasons this endpoint uniquely combines:
 * `prune` defaults to TRUE and pruneStale issues Event.deleteMany, each call fans out
 * to ~700 upstream requests plus LLM tagging on the owner's paid keys, and repeated
 * calls get the deployment IP banned by Meetup, Luma and Eventbrite. It was previously
 * reachable by anyone on the internet with no credentials at all.
 *
 * The GitHub Actions cron does NOT use this route — daily-scrape.yml runs
 * `npm run scrape` directly — so gating it breaks no automation.
 */
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  const gate = await requireAdmin();
  if ('response' in gate) return gate.response;

  try {
    let body: Record<string, unknown> = {};
    try {
      body = await request.json();
    } catch {
      // No body is fine — run with defaults.
    }

    const fast = body.fast === true;
    const options: PipelineOptions = {
      skipLlm: body.skipLlm === true,
      prune: body.prune !== false,
      includeEventbrite: !fast,
      includeCompanyPages: !fast,
      ...(fast ? { lumaEnrichBudget: 25, meetupEnrichBudget: 25, maxMeetupGroups: 40 } : {}),
    };

    console.log(`Scraper triggered via API (fast=${fast})`);
    const result = await runPipeline(options);

    return NextResponse.json({
      success: true,
      summary: {
        scraped: result.totalScraped,
        unique: result.uniqueRaw,
        inserted: result.ingestion.inserted,
        updated: result.ingestion.updated,
        merged: result.ingestion.crossSourceMerged,
        duplicates: result.ingestion.duplicates,
        pruned: result.pruned,
        durationMs: result.durationMs,
      },
      sources: result.sources,
      publishedReviewIds: result.publishedReviewIds ?? [],
      // Ingestion records write failures separately from source and cleanup errors.
      errorCount: result.errors.length + result.ingestion.errors,
    });
  } catch (error) {
    /*
     * NO ECHOED MESSAGE. A pipeline failure surfaces whatever threw deepest: a Mongoose
     * ValidationError naming the Event model and a schema path, an LLM provider's rejection body,
     * or an upstream fetch error carrying the full source URL. `result.errors` already reports
     * per-source health to the admin dashboard in the SUCCESS body, which is the right channel
     * for it; the crash wording is in the server log.
     *
     * Always a 500, even for a ValidationError: the caller sent three booleans, and whatever the
     * schema refused came from a scraped page, not from them. That same page text is why the log
     * line goes through `errorLogLine` — it is third-party text, and it must not forge log lines.
     */
    console.error('Scraper API error:', errorLogLine(error));
    return NextResponse.json({ success: false, error: 'The scrape run failed' }, { status: 500 });
  }
}

/** GET /api/scrape — describe the endpoint. */
export async function GET() {
  return NextResponse.json({
    message: 'Use POST to trigger a scraper run.',
    body: { fast: 'boolean — skip slow sources', skipLlm: 'boolean', prune: 'boolean' },
  });
}
