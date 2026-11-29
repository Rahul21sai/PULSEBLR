import { previewSource, type PreviewSource } from './preview-return';
import { safeCallbackUrl } from './auth-callback-url';

const KEY = 'pulseblr.google-login-retry.v1';
const LIFETIME = 10 * 60_000;
type TabStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

// Auth.js sends a cancelled OAuth attempt to /login?error=… and drops its destination.
// Keep just the latest explicit attempt in this tab. This never authorizes a save.
export function rememberGoogleLogin(target: string, saveNonce?: string | null, source?: PreviewSource, storage?: TabStorage) {
  try {
    (storage ?? window.sessionStorage).setItem(KEY, JSON.stringify({
      callbackUrl: safeCallbackUrl(target), saveNonce, source, expires: Date.now() + LIFETIME,
    }));
  } catch { /* The provider callback still carries the destination if storage is disabled. */ }
}

export function interruptedGoogleLogin(storage?: TabStorage): string | null {
  try {
    const tab = storage ?? window.sessionStorage;
    const item = JSON.parse(tab.getItem(KEY) || 'null');
    if (!item) return null;
    if (!Number.isFinite(item.expires) || item.expires <= Date.now()) {
      tab.removeItem(KEY);
      return null;
    }
    const query = new URLSearchParams({ callbackUrl: safeCallbackUrl(item.callbackUrl) });
    if (typeof item.saveNonce === 'string' && item.saveNonce) query.set('saveIntent', item.saveNonce);
    const source = previewSource(item.source);
    if (source) query.set('preview', source);
    return '/login?' + query.toString();
  } catch { return null; }
}

export function clearGoogleLogin() {
  try { window.sessionStorage.removeItem(KEY); } catch { /* Storage is optional. */ }
}
