import { redirect } from 'next/navigation';
import { getCurrentUserId } from '@/lib/auth-helpers';
import { loginHref } from '@/lib/auth-callback-url';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { absoluteUrl } from '@/lib/canonical-origin';

const title = 'Companies hosting Bengaluru tech events | PulseBLR';
const description = 'Find Bengaluru tech events by company. Explore upcoming meetups, flagship conferences and official event calendars.';
const url = absoluteUrl('/companies');
const images = [{ url: absoluteUrl('/brand/cover'), width: 1200, height: 630 }];

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  title, description, alternates: { canonical: url },
  openGraph: { title, description, url, images, type: 'website', siteName: 'PulseBLR', locale: 'en_IN' },
  twitter: { card: 'summary_large_image', title, description, images },
};

export default async function CompaniesLayout({ children }: { children: ReactNode }) {
  if (!await getCurrentUserId()) redirect(loginHref('/companies'));
  return children;
}
