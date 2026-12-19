import type { MetadataRoute } from 'next';

import { publishedTopics } from '@/lib/events/topic-counts';
import { absoluteUrl } from '@/lib/canonical-origin';

/**
 * Only public landing pages, previews and topic summaries belong here. Event details and
 * companies require a session. Token-addressed cards and intake forms stay unlisted too.
 */

/**
 * Re-generated hourly rather than on every request.
 *
 * A sitemap changes when the scrape runs — once a day — so per-request generation would spend a
 * database query on every crawler hit to return the same bytes. `revalidate` also keeps this a
 * cached route, which is what stops a crawler burst from becoming a query burst.
 */
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  const staticEntries: MetadataRoute.Sitemap = [
    { url: absoluteUrl('/'), lastModified: now, changeFrequency: 'hourly', priority: 1 },
    { url: absoluteUrl('/topics'), lastModified: now, changeFrequency: 'daily', priority: 0.8 },
    /*
     * `/mcp` is the MCP server's connect page, and it is worth submitting. It is how a developer
     * discovers that this corpus is queryable from inside Claude, and the competitor advertises the
     * same capability on its free tier — so this is a distribution asset, not an internal page.
     * Static config, so it changes only when the tool list does.
     *
     * The ENDPOINT is a different matter and is correctly not here: `app/robots.ts` disallows
     * `/api/`, which covers `/api/mcp`. A crawler has no use for a JSON-RPC POST target.
     */
    { url: absoluteUrl('/mcp'), lastModified: now, changeFrequency: 'monthly', priority: 0.5 },
    /*
     * `/digest` — this week's public digest. Submitted for three reasons: it is public and carries
     * no user data (it goes through `buildEventFilter(params, null)`, the anonymous viewer), it
     * genuinely changes weekly, and every digest email links to it, so a crawler will reach it
     * regardless of whether it is listed. Higher priority than `/mcp` because it is a reader's page
     * rather than a builder's.
     */
    { url: absoluteUrl('/digest'), lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: absoluteUrl('/events'), lastModified: now, changeFrequency: 'hourly', priority: 0.9 },
    { url: absoluteUrl('/about'), changeFrequency: 'monthly', priority: 0.5 },
  ];

  /*
   * A database failure degrades to the static entries instead of failing the build or the request.
   *
   * This route is prerendered, so an unreachable Atlas at build time would otherwise take the whole
   * deployment down over a file that search engines poll hourly. A short sitemap costs a day of
   * crawl freshness; a failed build costs the release.
   */
  try {
    const topics = await publishedTopics();

    const topicEntries: MetadataRoute.Sitemap = topics.map(({ topic }) => ({
      url: absoluteUrl(`/topics/${topic.slug}`),
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.7,
    }));

    return [...staticEntries, ...topicEntries];
  } catch (error) {
    console.error('sitemap: falling back to static entries only', error);
    return staticEntries;
  }
}
