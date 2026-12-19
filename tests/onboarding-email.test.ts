import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import { GET, PUT } from '@/app/api/me/preferences/route';
import User from '@/lib/models/User';
import { remindersEnabled } from '@/lib/notifications/reminder-policy';
import { digestDecision } from '@/lib/notifications/digest-schedule';

const loadUser = vi.hoisted(() => vi.fn());
vi.mock('@/lib/mongodb', () => ({ default: async () => undefined }));
vi.mock('@/lib/api-auth', () => ({ requireUser: async () => ({ userId: 'viewer' }) }));
vi.mock('@/auth', () => ({ auth: async () => ({ user: {} }) }));
vi.mock('@/lib/user-record', () => ({ ensureUser: loadUser }));

// Keep the real schema, handlers and email eligibility checks. Stub only persistence and login.
function account(preferences?: object) {
  const user = new User({ googleId: 'viewer', name: 'Sample', email: 'member@example.test', preferences });
  vi.spyOn(user, 'save').mockResolvedValue(user);
  loadUser.mockResolvedValue(user);
  return user;
}

async function save(patch: object) {
  const response = await PUT(new NextRequest('https://example.test/api/me/preferences', {
    method: 'PUT',
    body: JSON.stringify(patch),
  }));
  expect(response.status).toBe(200);
  return (await response.json()).preferences;
}

const monday = new Date('2026-09-07T02:30:00Z');
const legacy = { remindersEnabled: true, digestFrequency: 'weekly', topics: ['AI/ML'] };
const off = { remindersEnabled: false, digestFrequency: 'off' };

describe('onboarding email choices', () => {
  it.each([undefined, legacy, { ...legacy, onboardedAt: null }])(
    'keeps mail off after Skip or dismiss, even with old defaults (%#)',
    async stored => {
      const user = account(stored);
      const initial = await (await GET()).json();
      expect(initial.preferences).toMatchObject({ ...off, onboarded: false });
      // Both the home prompt and Skip send an empty patch, including on older clients.
      expect(await save({})).toMatchObject({ ...off, onboarded: true });
      expect(user.save).toHaveBeenCalledOnce();
      expect(user.preferences.onboardedAt).toBeInstanceOf(Date);
      expect(user.preferences.topics).toEqual(stored?.topics ?? []);
      expect(remindersEnabled(user)).toBe(false);
      expect(digestDecision(user, monday).outcome).toBe('off');
    }
  );

  it('keeps a feed-only edit separate from both email choices', async () => {
    const user = account(legacy);
    expect(await save({ areas: ['Whitefield'] })).toMatchObject(off);
    expect(remindersEnabled(user)).toBe(false);
    expect(digestDecision(user, monday).outcome).toBe('off');
  });

  it('allows explicit reminders without subscribing to the digest', async () => {
    const user = account();
    await save({ remindersEnabled: true });
    expect(remindersEnabled(user)).toBe(true);
    expect(digestDecision(user, monday).outcome).toBe('off');
  });

  it('allows separate opt-ins and keeps an existing choice when skipping again', async () => {
    const user = account(legacy);
    await save({ digestFrequency: 'daily' });
    expect(remindersEnabled(user)).toBe(false);
    expect(digestDecision(user, monday).outcome).toBe('due');
    await save({ remindersEnabled: true });
    const firstVisit = user.preferences.onboardedAt;
    await save({});
    expect(user.preferences.onboardedAt).toEqual(firstVisit);
    expect(remindersEnabled(user)).toBe(true);
    expect(digestDecision(user, monday).outcome).toBe('due');
    await save({ remindersEnabled: false });
    await save({});
    expect(remindersEnabled(user)).toBe(false);
    expect(digestDecision(user, monday).outcome).toBe('due');
  });
});
