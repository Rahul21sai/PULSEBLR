import { loginHref, safeCallbackUrl } from '../auth-callback-url';

const KEY = 'pulseblr.tracker-save.v1';
const TTL_MS = 10 * 60_000;
const EVENT_ID = /^[a-f\d]{24}$/i;
export const SAVE_RETURN = '/complete-save';

type TabStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

// Resolve access at use time. Browsers can deny sessionStorage even when the page renders normally.
const tab: TabStorage = {
  getItem: key => window.sessionStorage.getItem(key),
  setItem: (key, value) => window.sessionStorage.setItem(key, value),
  removeItem: key => window.sessionStorage.removeItem(key),
};

export interface SaveIntent {
  nonce: string;
  eventId: string;
  returnTo: string;
  expiresAt: number;
  owner: string | null;
}

export function beginSave(eventId: string, target: string, owner: string | null, storage = tab) {
  if (!EVENT_ID.test(eventId)) throw new Error('Invalid event');
  const returnTo = safeCallbackUrl(target);
  const intent: SaveIntent = { nonce: crypto.randomUUID(), eventId, returnTo, owner, expiresAt: Date.now() + TTL_MS };
  storage.setItem(KEY, JSON.stringify(intent));
  return pendingLoginHref(intent);
}

function pendingLoginHref(intent: SaveIntent) {
  const login = loginHref(intent.returnTo);
  return login + (login.includes('?') ? '&' : '?') + 'saveIntent=' + encodeURIComponent(intent.nonce);
}

/** Auth.js returns provider cancellations to /login?error=… without its original query. */
export function interruptedSaveLogin(storage = tab) {
  const intent = read(storage);
  if (!intent || intent.expiresAt <= Date.now()) return null;
  return pendingLoginHref(intent);
}

export function saveReturnHref(nonce: string, returnTo: string) {
  return SAVE_RETURN + '?' + new URLSearchParams({ intent: nonce, returnTo: safeCallbackUrl(returnTo) });
}

function read(storage: TabStorage): SaveIntent | null {
  try {
    const value = JSON.parse(storage.getItem(KEY) || 'null') as SaveIntent | null;
    if (!value || typeof value.nonce !== 'string' || typeof value.returnTo !== 'string' ||
        !EVENT_ID.test(value.eventId) || !Number.isFinite(value.expiresAt) ||
        (value.owner !== null && typeof value.owner !== 'string')) return null;
    return value;
  } catch {
    return null;
  }
}

export function discardSave(nonce: string, storage = tab) {
  if (read(storage)?.nonce === nonce) storage.removeItem(KEY);
}

/** Only a click in this tab can authorize an OAuth return. Bind any retries to the account that returned. */
export function claimSave(nonce: string, target: string, owner: string, storage = tab): SaveIntent | null {
  const intent = read(storage);
  if (!owner || !nonce || !intent || intent.nonce !== nonce || intent.returnTo !== target) return null;
  if (intent.expiresAt <= Date.now() || (intent.owner !== null && intent.owner !== owner)) {
    discardSave(nonce, storage);
    return null;
  }
  if (!intent.owner) {
    intent.owner = owner;
    storage.setItem(KEY, JSON.stringify(intent));
  }
  return intent;
}

export async function saveToTracker(eventId: string, owner: string) {
  const response = await fetch('/api/tracker', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-PulseBLR-Tracker-Owner': owner,
      'X-PulseBLR-Bookmark': 'true',
    },
    body: JSON.stringify({ eventId, status: 'Interested' }),
  });
  // Older servers return 409 when the user is already tracking this event.
  if (response.ok || response.status === 409) return 'saved';
  if (response.status === 401) return 'unauthorized';
  if (response.status === 412) return 'changed-account';
  if (response.status === 404) return 'unavailable';
  return 'error';
}

export async function unsaveFromTracker(eventId: string, owner: string) {
  const response = await fetch('/api/tracker?' + new URLSearchParams({ eventId }), {
    method: 'DELETE',
    headers: { 'X-PulseBLR-Tracker-Owner': owner, 'X-PulseBLR-Bookmark': 'true' },
  });
  if (response.ok) return 'removed';
  if (response.status === 409) return 'manage-tracker';
  if (response.status === 401) return 'unauthorized';
  if (response.status === 412) return 'changed-account';
  return 'error';
}
