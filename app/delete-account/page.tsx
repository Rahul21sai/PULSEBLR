import type { Metadata } from 'next';
import Link from 'next/link';
import { publicSupportEmail } from '@/lib/public-support';

export const metadata: Metadata = {
  title: 'Delete your PulseBLR account',
  description: 'Delete your PulseBLR account and associated private data.',
};

export default async function DeleteAccountPage({
  searchParams,
}: {
  searchParams: Promise<{ complete?: string }>;
}) {
  const { complete } = await searchParams;
  const supportEmail = publicSupportEmail();
  const completed = complete === '1';

  return (
    <main className="mx-auto min-h-screen max-w-[900px] px-5 py-10 text-[var(--ink)] md:px-8 md:py-16" data-pulseblr-route="delete-account">
      <p className="ty-meta">PulseBLR account controls</p>
      <h1 className="t-display mt-2">
        {completed ? 'Your account was deleted' : 'Delete your account'}
      </h1>
      <p className="ty-body mt-4 text-[var(--ink-2)]">
        {completed
          ? 'PulseBLR removed the account and private data stored for it.'
          : 'Sign in, open Settings, and use Delete account. You will type DELETE before anything is removed.'}
      </p>

      <h2 className="ty-section mt-8">What is removed</h2>
      <p className="mt-3 text-[14px] leading-7 text-[var(--ink-2)]">
        Your profile, preferences, saved and tracked events, submitted events, contacts, people,
        private notes, folders, base and event-specific cards, card exchange invitations, card and calendar links, MCP tokens,
        push subscriptions, reminder records, and digest records are permanently deleted.
      </p>

      <h2 className="ty-section mt-8">What PulseBLR cannot recall</h2>
      <p className="mt-3 text-[14px] leading-7 text-[var(--ink-2)]">
        Anyone who saved your published card keeps their copy in their own contacts. You can ask
        that person to delete it. To remove a card photo from the website that hosts it, contact
        the image host. You can delete delivered emails and imported calendar entries in the
        services where you received them.
      </p>
      <p className="mt-3 text-[14px] leading-7 text-[var(--ink-2)]">
        Deleting your account removes scans waiting to upload on this device. On any other
        device you used, clear PulseBLR&apos;s site data to remove them.
      </p>

      <div className="mt-8 flex flex-wrap gap-3">
        {!completed && (
          <Link
            href="/login?callbackUrl=/settings"
            className="rounded-full bg-[var(--ink)] px-5 py-3 text-[13px] font-semibold text-[var(--accent-ink)]"
          >
            Sign in to delete
          </Link>
        )}
        <Link
          href="/settings"
          className="rounded-full border border-[var(--rule)] px-5 py-3 text-[13px] font-semibold"
        >
          Open Settings
        </Link>
      </div>

      <p className="mt-10 text-[13px] text-[var(--ink-2)]">
        Cannot sign in? Email{' '}
        <a
          className="font-semibold text-[var(--accent)]"
          href={`mailto:${supportEmail}`}
        >
          {supportEmail}
        </a>{' '}
        from the Google account you used for PulseBLR.
      </p>

      <p className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-[13px]">
        <Link href="/privacy" className="font-semibold text-[var(--accent)] hover:underline">
          Privacy policy
        </Link>
        <Link href="/terms" className="font-semibold text-[var(--accent)] hover:underline">
          Terms of use
        </Link>
        <Link href="/cookies" className="font-semibold text-[var(--accent)] hover:underline">
          Cookies
        </Link>
      </p>
    </main>
  );
}
