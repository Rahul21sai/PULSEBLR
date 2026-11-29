'use client';

import { signIn } from 'next-auth/react';
import { useEffect, useState } from 'react';
import { safeCallbackUrl } from '@/lib/auth-callback-url';
import { rememberGoogleLogin } from '@/lib/google-login-retry';
import { previewReturnHref, type PreviewSource } from '@/lib/preview-return';
import { saveReturnHref } from '@/lib/tracker/save-intent';

type Props = {
  source: PreviewSource | 'login';
  retrySource?: PreviewSource;
  callbackUrl?: string;
  saveNonce?: string | null;
  className?: string;
};

export default function DirectoryGoogleButton({ source, retrySource, callbackUrl, saveNonce, className }: Props) {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    const resume = () => setOpening(false);
    window.addEventListener('pageshow', resume);
    return () => window.removeEventListener('pageshow', resume);
  }, []);

  async function continueWithGoogle() {
    if (opening) return;
    setOpening(true);
    setError(false);
    const { pathname, search, hash } = window.location;
    const target = safeCallbackUrl(callbackUrl ?? pathname + search + hash);
    const preview = source === 'login' ? retrySource : source;
    const destination = saveNonce ? saveReturnHref(saveNonce, target) : target;
    rememberGoogleLogin(target, saveNonce, preview);
    try {
      await signIn('google', { redirectTo: preview ? previewReturnHref(preview, destination) : destination });
    } catch {
      setError(true);
      setOpening(false);
    }
  }

  return (
    <>
      <button
        type="button"
        data-sign-in-source={source}
        onClick={continueWithGoogle}
        disabled={opening}
        className={className ?? 'pressable inline-flex min-h-12 items-center justify-center gap-3 rounded-[var(--r-flat)] bg-[var(--accent)] px-6 font-semibold text-[var(--accent-ink)] disabled:opacity-60'}
      >
        <span className="grid h-5 w-5 place-items-center rounded-full bg-[var(--surface)]">
          <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05" />
            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
          </svg>
        </span>
        {opening ? 'Opening Google…' : 'Continue with Google'}
      </button>
      {error && <p role="alert" className="mt-2 text-sm text-[var(--live)]">Couldn’t reach Google. Check your connection and try again.</p>}
    </>
  );
}
