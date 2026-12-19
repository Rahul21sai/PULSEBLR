import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AccountProfile from '@/app/components/AccountProfile';
import { DesktopNav, MobileBottomNav } from '@/app/components/NavBar';

const viewer = vi.hoisted(() => ({ path: '/dashboard', status: 'authenticated' }));
vi.mock('next/navigation', () => ({
  usePathname: () => viewer.path,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({}),
}));
vi.mock('next-auth/react', () => ({
  useSession: () => ({
    status: viewer.status,
    data: viewer.status === 'authenticated'
      ? { user: { name: 'Sample member', email: 'member@example.test' } }
      : null,
  }),
}));
vi.mock('@/app/components/ThemeToggle', () => ({ default: () => null }));

describe('profile and account navigation', () => {
  beforeEach(() => {
    viewer.path = '/dashboard';
    viewer.status = 'authenticated';
  });

  it.each([
    ['/dashboard', '/settings'],
    ['/settings', '/dashboard'],
  ] as const)('puts sign out and a shortcut on %s', (page, destination) => {
    const html = renderToStaticMarkup(createElement(AccountProfile, { page }));
    expect(html).toContain('Sample member');
    expect(html).toContain('member@example.test');
    expect(html).toContain('href="' + destination + '"');
    expect(html.match(/Sign out<\/button>/g)).toHaveLength(1);
    expect(html).not.toContain('href="/login');
  });

  it('keeps the dashboard on the avatar and exposes Profile on the phone', () => {
    const desktop = renderToStaticMarkup(createElement(DesktopNav));
    expect(desktop).toMatch(/<a[^>]*aria-label="Dashboard and profile[^>]*href="\/dashboard"/);
    for (const page of ['/settings', '/dashboard']) {
      viewer.path = page;
      const mobile = renderToStaticMarkup(createElement(MobileBottomNav));
      expect(mobile).toMatch(/<a[^>]*aria-current="page"[^>]*aria-label="Profile and settings"[^>]*href="\/settings"/);
      expect(mobile.match(/aria-current="page"/g)).toHaveLength(1);
    }
  });

  it('waits for the session before offering either action', () => {
    viewer.status = 'loading';
    const html = renderToStaticMarkup(createElement(AccountProfile, { page: '/dashboard' }));
    expect(html).toContain('Checking your account');
    expect(html).not.toMatch(/Sign in|Sign out/);
  });

  it('keeps the settings return link when signed out', () => {
    viewer.status = 'unauthenticated';
    const html = renderToStaticMarkup(createElement(AccountProfile, { page: '/settings' }));
    expect(html).toContain('href="/login?callbackUrl=%2Fsettings"');
    expect(html).not.toMatch(/Sign out|member@example.test/);
  });
});
