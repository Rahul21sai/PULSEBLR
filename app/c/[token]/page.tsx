import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { loadPublicCard } from '@/lib/cards/service';
import { auth } from '@/auth';
import SaveToFolder from './SaveToFolder';
import CardIdentity from '@/app/components/cards/CardIdentity';
import CardLinks from '@/app/components/cards/CardLinks';

/**
 * PUBLIC — somebody's card, reached by scanning their QR.
 *
 * A SERVER component on purpose, for three reasons:
 *   1. It must render for a visitor with no session and no app. That is the whole point: the
 *      QR encodes a plain https URL so a stock phone camera can open it.
 *   2. It needs `metadata`, which a client component cannot export — this link gets shared.
 *   3. It reads the card directly, so there is no client round trip before the name appears.
 *
 * It is NOT under any path listed in `proxy.ts`'s `PROTECTED`, which is what keeps it public;
 * `scripts/diag-api-auth.ts` asserts that its data endpoint stays reachable signed-out, so
 * accidentally locking it would be caught.
 */

export const dynamic = 'force-dynamic';

type CardPageProps = { params: Promise<{ token: string }>; searchParams: Promise<{ event?: string | string[] }> };

async function selectedEvent(searchParams: CardPageProps['searchParams']): Promise<string | undefined> {
  const event = (await searchParams).event;
  return Array.isArray(event) ? '' : event;
}

export async function generateMetadata({
  params, searchParams,
}: CardPageProps): Promise<Metadata> {
  const { token } = await params;
  const card = await loadPublicCard(token, await selectedEvent(searchParams));
  if (!card) return { title: 'Card not found · PulseBLR', robots: { index: false, follow: false } };

  return {
    title: `${card.displayName} · PulseBLR`,
    description: [card.role, card.company].filter(Boolean).join(' at ') || 'Contact card',
    // Never indexed. A shareable link to a person's contact details has no business in a
    // search engine, and the token would then be permanently public.
    robots: { index: false, follow: false },
  };
}

export default async function PublicCardPage({ params, searchParams }: CardPageProps) {
  const { token } = await params;
  const eventToken = await selectedEvent(searchParams);
  const card = await loadPublicCard(token, eventToken);
  if (!card) notFound();
  const session = await auth();

  return (
    <main className="min-h-screen bg-[var(--paper)] px-4 py-10">
      <div className="mx-auto max-w-[420px]">
        {/* ELEVATION IS A RING, NOT A BLUR — `card-shadow` resolves to `--lift-1: none`, so this
            panel had a 22px radius around nothing. A hairline gives it the edge the fog never did.
            The NAME is `.ty-h1` serif: a person, which is what this whole page is. */}
        <section className="bg-[var(--surface)] p-6 text-center shadow-[inset_0_0_0_1px_var(--rule)]">
          <CardIdentity card={card} />

          <CardLinks card={card} />

          {/**
           * The path for a visitor WITHOUT the app, which is most of them. A .vcf goes straight
           * into the phone's address book.
           */}
          <a
            href={`/api/card/${token}?format=vcf${eventToken !== undefined ? `&event=${encodeURIComponent(eventToken)}` : ''}`}
            className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 r-touch bg-[var(--ink)] text-[14px] font-semibold text-[var(--accent-ink)] pressable"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[18px]">person_add</span>
            Save to contacts
          </a>
        </section>

        {/**
         * THE SWAP. If the visitor also uses PulseBLR they can file this person into one of
         * their own folders, and then show their own code back.
         *
         * Note what this does NOT do: it never writes into the card owner's data. The visitor's
         * save is the visitor's own row, and the "show them my code" button just opens the
         * visitor's own card screen. Both writes are self-owned, so there is no cross-user
         * write and no consent model to get wrong.
         */}
        {session?.user?.id ? (
          <SaveToFolder key={`${token}:${eventToken ?? ''}`} card={card} />
        ) : (
          <section className="mt-4 bg-[var(--surface)] p-5 text-center shadow-[inset_0_0_0_1px_var(--rule)]">
            <p className="text-[13px] leading-relaxed text-[var(--ink-2)]">
              PulseBLR finds Bengaluru engineering events worth going to, and keeps track of who
              you met at them.
            </p>
            <Link
              href={`/login?callbackUrl=${encodeURIComponent(`/c/${token}${eventToken !== undefined ? `?event=${encodeURIComponent(eventToken)}` : ''}`)}`}
              className="pressable mt-3 inline-flex h-10 items-center r-touch bg-[var(--paper)] px-5 text-[13px] font-semibold text-[var(--ink)] shadow-[inset_0_0_0_1px_var(--rule)]"
            >
              Sign in to save to People
            </Link>
          </section>
        )}
      </div>
    </main>
  );
}
