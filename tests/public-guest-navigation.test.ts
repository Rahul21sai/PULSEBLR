import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AppShell from '@/app/components/AppShell';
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
  return renderToStaticMarkup(createElement(AppShell, { children: 'Page content' }));
}

describe('public navigation', () => {
  beforeEach(() => {
    viewer.path = '/events';
    viewer.search = '';
    viewer.member = false;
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

  it('links guests through sign-in and members directly to email preferences', () => {
    const preferences = () => renderToStaticMarkup(createElement(MemberLink, {
      href: '/onboarding', children: 'Choose email frequency', guestLabel: 'Sign in for email updates',
    }));
    expect(preferences()).toContain('href="/login?callbackUrl=%2Fonboarding">Sign in for email updates');
    viewer.member = true;
    expect(preferences()).toContain('href="/onboarding">Choose email frequency');
  });
});
