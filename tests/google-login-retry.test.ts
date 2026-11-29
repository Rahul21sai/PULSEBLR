import { GET } from '../app/preview-return/route';
import { previewReturnHref } from '../lib/preview-return';
import { describe, expect, it } from 'vitest';
import { interruptedGoogleLogin, rememberGoogleLogin } from '../lib/google-login-retry';

function createTab() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

describe('Google retry after provider cancellation', () => {
  it('restores the latest attempt with its original filters, date and fragment', () => {
    const tab = createTab();
    rememberGoogleLogin('/?q=R%26D#results', 'older-save', 'home', tab);
    const target = '/calendar?date=2026-12-01&series=R%26D#agenda';
    rememberGoogleLogin(target, null, 'calendar', tab);
    const retry = new URL(interruptedGoogleLogin(tab)!, 'https://pulse.test');
    expect(retry.pathname).toBe('/login');
    expect(retry.searchParams.get('callbackUrl')).toBe(target);
    expect(retry.searchParams.has('saveIntent')).toBe(false);
    expect(retry.searchParams.get('preview')).toBe('calendar');
  });

  it('keeps a save attached to the same event and rejects off-site destinations', () => {
    const tab = createTab();
    rememberGoogleLogin('/events/123#location', 'save-1', undefined, tab);
    const params = new URL(interruptedGoogleLogin(tab)!, 'https://pulse.test').searchParams;
    expect(params.get('saveIntent')).toBe('save-1');
    expect(params.get('callbackUrl')).toBe('/events/123#location');
    rememberGoogleLogin('//external.test', undefined, undefined, tab);
    expect(new URL(interruptedGoogleLogin(tab)!, 'https://pulse.test').searchParams.get('callbackUrl')).toBe('/');
  });
});


describe('returning from Google', () => {
  it.each([
    ['home', '/?q=R%26D&feed=following#events'],
    ['calendar', '/calendar?date=2026-12-01#agenda'],
    ['topic', '/topics/engineering?sort=earliest'],
    ['home', '/complete-save?intent=test&returnTo=%2F%3Fq%3DR%2526D%23events'],
  ] as const)('keeps the exact %s destination', (source, target) => {
    const response = GET(new Request(new URL(previewReturnHref(source, target), 'https://pulse.test')));
    expect(response.status).toBe(303);
    expect(response.headers.get('Location')).toBe(target);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
  });

  it.each(['//other.test', '/%2fevil.test', '/a/..//other.test', '/preview-return', '/login'])(
    'returns home for a non-directory destination', (target) => {
      const query = new URLSearchParams({ returnTo: target });
      const response = GET(new Request('https://pulse.test/preview-return?' + query));
      expect(response.headers.get('Location')).toBe('/');
    },
  );
});
