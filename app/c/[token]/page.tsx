import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { loadPublicCard } from '@/lib/cards/service';
import { auth } from '@/auth';
import SaveToFolder from './SaveToFolder';
import CardIdentity from '@/app/components/cards/CardIdentity';
import CardLinks from '@/app/components/cards/CardLinks';
import GuestReply from '@/app/components/cards/GuestReply';
import styles from '@/app/components/cards/CardDesign.module.css';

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
  const eventQuery = eventToken === undefined ? '' : 'event=' + encodeURIComponent(eventToken);
  const api = '/api/card/' + encodeURIComponent(token);
  const contactUrl = api + '?format=vcf' + (eventQuery ? '&' + eventQuery : '');
  const returnTo = '/c/' + encodeURIComponent(token) + (eventQuery ? '?' + eventQuery : '');

  return (
    <main className="min-h-screen bg-[var(--paper)] px-3 py-5 sm:px-6 sm:py-12">
      <div className={styles.publicCard}>
        <section className={styles.stock}>
          <CardIdentity card={card} />
          <div className="p-4 sm:p-6">
            {session?.user?.id && <a href={contactUrl}
              className="pressable flex min-h-12 w-full items-center justify-center gap-2 r-touch bg-[var(--accent)] px-4 text-[14px] font-semibold text-[var(--accent-ink)]"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">person_add</span>
              Save to contacts
            </a>}
            <CardLinks card={card} />
          </div>
        </section>

        {session?.user?.id ? (
          <SaveToFolder key={`${token}:${eventToken ?? ''}`} card={card} />
        ) : (
          <div className={styles.exchangePanel}>
            <h2 className="ty-section">{card.allowGuestReplies ? 'Exchange cards' : 'Keep this card'}</h2>
            <GuestReply key={returnTo} reusable card={card} contactUrl={contactUrl}
              guestUrl={api + '/guest' + (eventQuery ? '?' + eventQuery : '')}
              loginUrl={'/login?callbackUrl=' + encodeURIComponent(returnTo)} />
          </div>
        )}
      </div>
    </main>
  );
}
