import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signOut } from 'next-auth/react';
import { signOutThisDevice } from '../lib/sign-out-client';

vi.mock('next-auth/react', () => ({ signOut: vi.fn() }));

const origin = 'https://pulseblr.example';
const endpoint = 'https://push.example/sub?id=123&key=a+b';
const replace = vi.fn();
const request = vi.fn();
const unsubscribe = vi.fn();
const deleteCache = vi.fn();

function installWorker() {
  const events = new EventTarget();
  const postMessage = vi.fn(() => {
    events.dispatchEvent(new MessageEvent('message', { data: { type: 'caches-purged' } }));
  });
  const getSubscription = vi.fn().mockResolvedValue({ endpoint, unsubscribe });
  const registration = { active: { postMessage }, pushManager: { getSubscription } };
  const getRegistration = vi.fn().mockResolvedValue(registration);
  vi.stubGlobal('navigator', { serviceWorker: Object.assign(events, { getRegistration }) });
  return { getRegistration, getSubscription, postMessage };
}

describe('signOutThisDevice', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('window', { location: { origin, replace } });
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('fetch', request);
    vi.stubGlobal('caches', { keys: async () => ['static', 'pages'], delete: deleteCache });
    vi.mocked(signOut).mockResolvedValue({ url: origin + '/' });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('releases only this device and purges both caches before ending the session', async () => {
    const { postMessage } = installWorker();
    const deleteDatabase = vi.fn();
    vi.stubGlobal('indexedDB', { deleteDatabase });
    await signOutThisDevice();

    expect(request).toHaveBeenCalledExactlyOnceWith(
      `/api/me/push?endpoint=${encodeURIComponent(endpoint)}`,
      expect.objectContaining({ method: 'DELETE', cache: 'no-store' }),
    );
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(postMessage).toHaveBeenCalledWith({ type: 'purge-caches' });
    expect(deleteCache.mock.calls).toEqual([['static'], ['pages']]);
    expect(deleteDatabase).not.toHaveBeenCalled();
    for (const action of [request, unsubscribe, postMessage, deleteCache]) {
      expect(action).toHaveBeenCalledBefore(vi.mocked(signOut));
    }
    expect(signOut).toHaveBeenCalledExactlyOnceWith({ redirect: false, redirectTo: '/' });
    expect(replace).toHaveBeenCalledWith('/');
  });

  it('never falls back to deleting all devices when there is no subscription', async () => {
    installWorker().getSubscription.mockResolvedValue(null);
    await signOutThisDevice();
    expect(request).not.toHaveBeenCalled();
    expect(signOut).toHaveBeenCalledOnce();
  });

  it('still signs out if local and remote cleanup fail', async () => {
    installWorker();
    unsubscribe.mockRejectedValue(new Error('Push unavailable'));
    request.mockRejectedValue(new Error('Request failed'));
    deleteCache.mockRejectedValue(new Error('Cache unavailable'));
    await signOutThisDevice();
    expect(replace).toHaveBeenCalledWith('/');
  });

  it('bounds stalled cleanup and aborts the pending push request', async () => {
    vi.useFakeTimers();
    installWorker().postMessage.mockImplementation(() => {});
    request.mockReturnValue(new Promise(() => {}));
    const pending = signOutThisDevice();
    await vi.advanceTimersByTimeAsync(1500);
    await pending;
    expect(request.mock.calls[0][1].signal.aborted).toBe(true);
    expect(signOut).toHaveBeenCalledOnce();
  });

  it('preserves subscriptions and cached pages if the device is offline', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    await expect(signOutThisDevice()).rejects.toThrow(/reconnect/i);
    expect(deleteCache).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it('keeps the page open to retry network and Auth.js errors', async () => {
    vi.mocked(signOut)
      .mockRejectedValueOnce(new Error('Network failed'))
      .mockResolvedValueOnce({ url: '/api/auth/error?error=MissingCSRF' });
    await expect(signOutThisDevice()).rejects.toThrow('Network failed');
    await expect(signOutThisDevice()).rejects.toThrow(/could not sign out/i);
    expect(replace).not.toHaveBeenCalled();
  });
});
