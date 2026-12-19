import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AboutPage from '@/app/about/page';
import AppShell from '@/app/components/AppShell';
import { canRestoreEventList } from '@/app/components/EventReturn';
import { MemberLink } from '@/app/components/PublicNav';

const viewer = vi.hoisted(() => ({ path: '/events', search: '', member: false }));
vi.mock('next/navigation', () => ({
  usePathname: () => viewer.path,
  useSearchParams: () => new URLSearchParams(viewer.search),
  useRouter: () => ({}),
}));
vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: viewer.member ? { user: { id: 'member' } } : null }),
}));
vi.mock('@/app/components/ThemeToggle', () => ({ default: () => null }));
vi.mock('@/app/components/InstallPrompt', () => ({ default: () => null }));

function shell() {
  return renderToStaticMarkup(createElement(AppShell, null, 'Page content'));
}

describe('public navigation', () => {
  beforeEach(() => {
    viewer.path = '/events';
    viewer.search = '';
    viewer.member = false;
  });

  it('explains event classification to signed-out visitors', ({ onTestFinished }) => {
    vi.stubEnv('PULSEBLR_SUPPORT_EMAIL', 'support@example.test');
    onTestFinished(() => { vi.unstubAllEnvs(); });
    viewer.path = '/about';
    const html = renderToStaticMarkup(createElement(AboutPage));
    expect(html).toContain('Anthropic’s Claude Sonnet 5.5 to classify event listings');
    expect(html).toContain('href="/events"');
  });

  it.each(['/events', '/events/demo', '/companies', '/digest', '/topics/ai'])(
    'offers signed-out readers discovery links and a separate sign-in on %s',
    path => {
      viewer.path = path;
      const html = shell();
      for (const href of ['/events', '/companies', '/digest', '/#demo']) {
        expect(html).toContain('href="' + href + '"');
      }
      expect(html).toContain('href="/login?callbackUrl=' + encodeURIComponent(path) + '"');
      expect(html).not.toMatch(/href="\/(?:tracker|people|settings|card|scan|add-event|calendar)\b/);
    }
  );

  it('retains the complete directory query when opening sign-in in another tab', () => {
    viewer.search = 'company=R%26D+Labs&tier=flagship&q=C%2B%2B';
    const login = shell().match(/href="(\/login\?[^"]+)"/)?.[1];
    expect(login).toBeDefined();
    expect(new URL(login!, 'https://example.org').searchParams.get('callbackUrl'))
      .toBe('/events?' + viewer.search);
  });

  it('keeps personal navigation for members on the same public route', () => {
    viewer.member = true;
    const html = shell();
    expect(html).toContain('href="/tracker"');
    expect(html).toContain('href="/people"');
    expect(html).toContain('href="/card?');
    expect(html).not.toContain('href="/login');
  });

  it.each([
    ['/', 'Home'],
    ['/events', 'Events'],
    ['/events/demo', 'Events'],
    ['/tracker', 'Tracker'],
    ['/people/person', 'People'],
  ])('keeps Home and Events distinct in both member bars on %s', (path, selected) => {
    viewer.path = path;
    viewer.member = true;
    const bars = shell().match(/<nav\b[^>]*aria-label="Main navigation"[\s\S]*?<\/nav>/g) ?? [];
    expect(bars).toHaveLength(2);
    for (const nav of bars) {
      const anchors = nav.match(/<a\b[\s\S]*?<\/a>/g) ?? [];
      expect(anchors.filter(link => link.includes('href="/events"') && link.includes('>Events<'))).toHaveLength(1);
      expect(anchors.filter(link => link.includes('href="/"') && link.includes('>Home<'))).toHaveLength(1);
      const active = anchors.filter(link => link.includes('aria-current="page"'));
      expect(active).toHaveLength(1);
      expect(active[0]).toContain('>' + selected + '<');
    }
  });

  it('restores directory history only for the event opened from that filtered page', () => {
    const position = { from: 'https://example.org/events?company=Atlassian&page=2', to: '/events/demo' };
    expect(canRestoreEventList('directory', position, position.to, 2)).toBe(true);
    expect(canRestoreEventList('origin', position, position.to, 2)).toBe(true);
    expect(canRestoreEventList('directory', undefined, position.to, 2)).toBe(false);
    expect(canRestoreEventList('directory', position, position.to, 1)).toBe(false);
    expect(canRestoreEventList('directory', position, '/events/other', 2)).toBe(false);
    for (const path of ['/?view=grid', '/calendar', '/topics/ai', '/events-archive']) {
      const other = { ...position, from: 'https://example.org' + path };
      expect(canRestoreEventList('directory', other, position.to, 2)).toBe(false);
      expect(canRestoreEventList('origin', other, position.to, 2)).toBe(true);
    }
  });

  it('links guests through sign-in and members directly to email preferences', () => {
    const preferences = () => renderToStaticMarkup(createElement(MemberLink, {
      href: '/onboarding', memberLabel: 'Choose email frequency', guestLabel: 'Sign in for email updates',
    }));
    expect(preferences()).toContain('href="/login?callbackUrl=%2Fonboarding">Sign in for email updates');
    viewer.member = true;
    expect(preferences()).toContain('href="/onboarding">Choose email frequency');
  });
});
