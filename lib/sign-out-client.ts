import { signOut } from 'next-auth/react';

const CLEANUP_TIMEOUT_MS = 1500;

async function releasePush(registration: ServiceWorkerRegistration, signal: AbortSignal) {
  const subscription = await registration.pushManager?.getSubscription();
  if (!subscription || signal.aborted) return;

  // The server needs the current session. Never use all=true here, even if this
  // browser has lost its subscription. Other devices still belong to the user.
  const endpoint = encodeURIComponent(subscription.endpoint);
  await Promise.allSettled([
    subscription.unsubscribe(),
    fetch(`/api/me/push?endpoint=${endpoint}`, { method: 'DELETE', cache: 'no-store', signal }),
  ]);
}

function purgeWorkerCaches(worker: ServiceWorker, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    navigator.serviceWorker.addEventListener('message', event => {
      if (event.data?.type === 'caches-purged') resolve();
    }, { signal });
    worker.postMessage({ type: 'purge-caches' });
  });
}

async function cleanWorker(signal: AbortSignal) {
  const registration = await navigator.serviceWorker?.getRegistration();
  if (!registration || signal.aborted) return;
  await Promise.allSettled([
    releasePush(registration, signal),
    registration.active && purgeWorkerCaches(registration.active, signal),
  ]);
}

async function purgePageCaches(signal: AbortSignal) {
  // Unsynced scans live in IndexedDB and must survive signing out.
  if (typeof caches === 'undefined') return;
  const names = await caches.keys();
  if (!signal.aborted) await Promise.allSettled(names.map(name => caches.delete(name)));
}

export async function signOutThisDevice(): Promise<void> {
  if (navigator.onLine === false) throw new Error('Reconnect to sign out.');

  // Bound the entire cleanup, including worker lookup and the authenticated DELETE.
  // Aborting also detaches the worker listener and cancels a stalled request.
  const controller = new AbortController();
  const { signal } = controller;
  const timer = setTimeout(() => controller.abort(), CLEANUP_TIMEOUT_MS);
  try {
    await Promise.race([
      new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true })),
      Promise.allSettled([cleanWorker(signal), purgePageCaches(signal)]),
    ]);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }

  // Auth.js also returns a URL for errors. Only leave the page on a confirmed
  // return to the requested home page, so the button can offer a retry otherwise.
  const result = await signOut({ redirect: false, redirectTo: '/' });
  if (!result?.url || new URL(result.url, window.location.origin).href !== `${window.location.origin}/`) {
    throw new Error('Could not sign out. Try again.');
  }
  window.location.replace('/');
}
