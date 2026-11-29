import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { FEED_FIELDS } from '@/lib/events/query';
import { stripComments } from './support/a11y-scan';

const root = path.resolve(import.meta.dirname, '..');
/** Source with comments blanked, so a comment that NAMES a forbidden call cannot trip or satisfy a rule. */
const code = (file: string) => stripComments(readFileSync(path.join(root, file), 'utf8'));

const PAGES = ['app/topics/[slug]/page.tsx', 'app/digest/page.tsx'] as const;

describe('saved state on public editorial pages', () => {
  it('the digest renders its public rows with viewer-specific saved state', () => {
    expect(code('app/digest/page.tsx')).toMatch(/<ViewerEventRows\b/);
  });

  // The gate's BEHAVIOUR is pinned where it is defined (`outbox-auto-drain.test.ts`); this pins that
  // the component is wired through it and asks nothing before it has a reader.
  it('ViewerEventRows asks only for a signed-in reader, and only the tracker route', () => {
    const src = code('app/topics/ViewerEventRows.tsx');
    expect(src).toMatch(/const viewerId = signedInAccount\(status, session\?\.user\?\.id\);/);
    expect(src).toMatch(/if \(!viewerId \|\| !hasRows\) return;/);
    expect(src).toContain("fetch('/api/tracker'");
  });
});

describe('neither public list knows its reader while it renders', () => {
  // Any of these in a page module would make its HTML depend on who asked for it.
  const SESSION_READS = [/\bgetCurrentUserId\b/, /\bauth\s*\(/, /from ['"]@\/auth['"]/, /\bcookies\s*\(/, /\bheaders\s*\(/];

  for (const page of PAGES) {
    it(`${page} reads no session`, () => {
      const src = code(page);
      for (const pattern of SESSION_READS) expect(src, String(pattern)).not.toMatch(pattern);
    });
  }
});

describe('topic listing data stays outside the public article', () => {
  it('passes the topic dimension to the member directory without serializing event records', () => {
    const article = code('app/topics/[slug]/page.tsx');
    expect(article).toContain('<TopicDirectory kind={topic.kind} name={topic.name}');
    expect(article).not.toMatch(/<ViewerEventRows|toFeedEvents|FEED_SELECT/);
    expect(article).toContain(".select('startDateTime format isFree')");
  });

  it('loads listed events from the signed-in feed within the public catalogue scope', () => {
    const list = code('app/topics/TopicDirectory.tsx');
    expect(list).toContain('signedInAccount(status, data?.user?.id)');
    expect(list).toContain('if (!viewer) return;');
    expect(list).toContain('publicOnly=true');
    expect(list).toContain('result.key !== key');
  });

  it('and that allowlist carries none of the fields the whole document leaked', () => {
    for (const field of ['createdByUserId', 'clusterKey', 'dedupHash', 'visibility', 'description']) {
      expect(FEED_FIELDS as readonly string[]).not.toContain(field);
    }
  });
});
