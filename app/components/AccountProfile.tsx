'use client';

import { useState } from 'react';
import { useSession } from 'next-auth/react';
import { loginHref } from '@/lib/auth-callback-url';
import { signOutThisDevice } from '@/lib/sign-out-client';
import { Button, ButtonLink } from './ui';

/** The avatar and the phone's Profile tab both put the same account actions first. */
export default function AccountProfile({ page }: { page: '/dashboard' | '/settings' }) {
  const { data, status } = useSession();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const user = data?.user;

  async function handleSignOut() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      await signOutThisDevice();
    } catch {
      setFailed(true);
      setPending(false);
    }
  }

  return (
    <section aria-label="Profile" className="rounded-[var(--r-flat)] border border-[var(--rule)] bg-[var(--surface)] p-4 sm:p-5">
      {status === 'loading' ? (
        <p role="status" className="ty-meta flex min-h-12 items-center">Checking your account…</p>
      ) : user ? (
        <>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              {user.image ? (
                // eslint-disable-next-line @next/next/no-img-element -- Google avatar CDN
                <img src={user.image} alt="" className="size-12 shrink-0 rounded-full object-cover" />
              ) : (
                <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] font-semibold text-[var(--accent)]">
                  {(user.name || user.email || '?').trim().charAt(0).toUpperCase()}
                </span>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="truncate text-[15px] font-semibold text-[var(--ink)]">{user.name || 'Signed in'}</p>
                  {user.isAdmin && (
                    <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent)]">
                      Admin
                    </span>
                  )}
                </div>
                <p className="truncate text-[13px] text-[var(--ink-2)]">{user.email}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
              {page === '/dashboard' ? (
                <ButtonLink href="/settings" tone="secondary" size="sm" icon="settings">Settings</ButtonLink>
              ) : (
                <ButtonLink href="/dashboard" tone="secondary" size="sm" icon="dashboard">Dashboard</ButtonLink>
              )}
              <Button tone="quiet" size="sm" onClick={handleSignOut} disabled={pending} aria-busy={pending}>
                <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none"
                  stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10 4H4v16h6M9 12h12m-5-5 5 5-5 5" />
                </svg>
                {pending ? 'Signing out…' : 'Sign out'}
              </Button>
            </div>
          </div>
          {failed && (
            <p role="alert" className="mt-3 text-sm text-[var(--live)]">
              Couldn’t sign out. Check your connection and try again.
            </p>
          )}
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="ty-meta">Sign in to track events and log who you met.</p>
          <ButtonLink href={loginHref(page)} size="sm">Sign in</ButtonLink>
        </div>
      )}
    </section>
  );
}
