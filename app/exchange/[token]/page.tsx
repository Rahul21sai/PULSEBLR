import type { Metadata } from 'next';
import ExchangeInvitation from './ExchangeInvitation';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Exchange contact cards · PulseBLR',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function ExchangePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <ExchangeInvitation key={token} token={token} />;
}
