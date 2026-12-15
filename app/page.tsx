import type { Metadata } from 'next';
import { getCurrentUserId } from '@/lib/auth-helpers';
import { absoluteUrl } from '@/lib/canonical-origin';
import { buildVCard } from '@/lib/contacts/vcf';
import { publicSupportEmail } from '@/lib/public-support';
import HomeClient from './HomeClient';

const title = 'PulseBLR | Bengaluru tech events and meetups';
const description = 'Find Bengaluru tech meetups, workshops and conferences. Save your plans, swap contact cards by QR and remember who you met at each event.';

export function generateMetadata(): Metadata {
  const url = absoluteUrl('/');
  const image = {
    url: absoluteUrl('/brand/cover'), width: 1200, height: 630, type: 'image/png',
    alt: 'PulseBLR. Bengaluru tech events. Real connections.',
  };
  return {
    title, description, alternates: { canonical: url },
    openGraph: { title, description, url, type: 'website', siteName: 'PulseBLR', locale: 'en_IN', images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  };
}

export default function Home() {
  // The Android preflight reads this marker before session resolution.
  return <div className="contents" data-pulseblr-route="home"><SessionHome /></div>;
}

async function SessionHome() {
  // Show visitors the landing page in the initial HTML. A returning member
  // keeps the directory skeleton until the browser confirms their session.
  const initialGuest = !(await getCurrentUserId());
  const demoVCard = buildVCard({
    name: 'Maya Rao', role: 'Product engineer', company: 'PulseBLR demo',
    email: 'maya@example.com',
  });
  return <HomeClient initialGuest={initialGuest} supportEmail={publicSupportEmail()} demoVCard={demoVCard} />;
}
