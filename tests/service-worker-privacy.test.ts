import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

async function workerFetch(path: string, offline = false, noStore = false) {
  const handlers = new Map<string, (event: unknown) => void>();
  const writes: string[] = [];
  let response: Promise<Response> | undefined;
  let cacheReads = 0;
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    self: { location: { origin: 'https://pulse.example' }, addEventListener: (name: string, handler: (event: unknown) => void) => handlers.set(name, handler) },
    URL, Response, Request, console,
    caches: {
      open: async () => ({ put: (request: { url: string }) => { writes.push(request.url); } }),
      match: async () => { cacheReads++; return new Response('old private content'); },
    },
    fetch: async () => {
      if (offline) throw new Error('offline');
      return new Response('fresh', { headers: noStore ? { 'Cache-Control': 'private, no-store' } : {} });
    },
  });
  handlers.get('fetch')?.({
    request: { method: 'GET', headers: new Headers(), url: path.startsWith('https:') ? path : `https://pulse.example${path}`, mode: path.startsWith('/api/') ? 'cors' : 'navigate' },
    respondWith: (result: Promise<Response>) => { response = result; },
  });
  const result = await (response ?? Promise.resolve(new Response('browser fetch')));
  await result.text();
  await Promise.resolve();
  return { status: result.status, writes, cacheReads };
}

describe('service worker sensitive responses', () => {
  it.each(['/api/people', '/api/people/abc', '/api/card/token', '/c/token', '/f/token', '/exchange/token', '/login?callbackUrl=%2Fexchange%2Ftoken', '/people', '/card', '/settings'])
    ('never caches %s', async path => {
      expect((await workerFetch(path)).writes).toEqual([]);
    });
  it.each(['/api/people', '/api/card/token', '/c/token', '/%63/token', '/f/token', '/exchange/token', '/login?callbackUrl=%2Fexchange%2Ftoken'])
    ('does not restore an old cached %s while offline', async path => {
      const result = await workerFetch(path, true);
      expect(result.status).toBe(503);
      expect(result.cacheReads).toBe(0);
    });
  it('respects no-store even on other successful public responses', async () => {
    expect((await workerFetch('/api/public', false, true)).writes).toEqual([]);
  });
  it('still caches ordinary public pages for offline fallback', async () => {
    expect((await workerFetch('/about')).writes).toEqual(['https://pulse.example/about']);
  });
  it('leaves external photo requests to the browser rather than caching them across accounts', async () => {
    expect((await workerFetch('https://images.example.com/person.jpg')).writes).toEqual([]);
  });
});
