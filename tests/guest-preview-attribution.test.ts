import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import NextAuth from 'next-auth';
import User from '@/lib/models/User';
import { previewReturnHref } from '@/lib/preview-return';

vi.mock('next-auth', () => ({ default: vi.fn(() => ({})) }));
vi.mock('@/lib/mongodb', () => ({ default: vi.fn() }));
vi.mock('@/lib/models/User', () => ({ default: { findOneAndUpdate: vi.fn() } }));
import '@/auth';

const origin = 'https://pulseblr.example';

async function googleLogin(callback: string, secure = true) {
  vi.stubEnv('AUTH_URL', origin);
  const config = vi.mocked(NextAuth).mock.calls[0][0];
  if (typeof config !== 'function') throw new Error('Expected a request-aware auth config');
  const request = new NextRequest(origin + '/api/auth/callback/google', {
    headers: { cookie: `${secure ? '__Secure-' : ''}authjs.callback-url=${encodeURIComponent(callback)}` },
  });
  const { callbacks } = await config(request);
  await callbacks!.jwt!({
    token: {}, account: { provider: 'google', providerAccountId: 'sub', type: 'oidc' },
    profile: { sub: 'sub', email: 'member@example.invalid' }, user: { id: 'sub' }, trigger: 'signIn',
  });
  return vi.mocked(User.findOneAndUpdate).mock.lastCall;
}

describe('preview attribution at a successful Google sign-in', () => {
  it.each([true, false])('sets the cohort only on insert, secure cookie %s', async secure => {
    const target = previewReturnHref('home', '/complete-save?intent=nonce&returnTo=%2F');
    expect(await googleLogin(origin + target, secure)).toEqual([
      { googleId: 'sub' },
      {
        $set: expect.objectContaining({ googleId: 'sub' }),
        $setOnInsert: { previewSignupAt: expect.any(Date) },
      },
      { upsert: true, new: true },
    ]);
  });

  it.each([
    origin + '/tracker',
    origin + '/preview-return?from=unrecognised',
    'https://other.example/preview-return?from=event-preview',
  ])('keeps an ordinary Google signup outside the cohort', async target => {
    const call = await googleLogin(target);
    expect(call?.[1]).toHaveProperty('$set');
    expect(call?.[1]).not.toHaveProperty('$setOnInsert');
  });
});
