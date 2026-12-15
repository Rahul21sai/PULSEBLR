'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { isProtectedPath } from '@/lib/protected-routes';
import { DesktopNav, MobileBottomNav, MobileHeader } from './NavBar';
import { PublicFooter, PublicHeader } from './PublicNav';
import publicStyles from './PublicNav.module.css';

/**
 * The standard page frame: desktop nav, mobile header, bottom nav, and the top/bottom
 * padding that keeps content clear of both fixed bars.
 *
 * Extracted because `app/tracker/page.tsx` had a local `Shell` and every other page
 * hand-rolled the same markup with slightly different padding. A fourth copy for the scan
 * surfaces would be the point at which the drift becomes permanent.
 *
 * `bare` renders NO chrome at all. The camera screen needs that: the nav is near-opaque `--surface`
 * and looks wrong over a viewfinder, and a full-bleed dark surface has nothing to align to.
 */
export default function AppShell({
  children,
  title,
  bare = false,
}: {
  children: ReactNode;
  /** Accessible mobile section label; each page supplies its visible heading. */
  title?: string;
  bare?: boolean;
}) {
  const pathname = usePathname();
  const { data: session } = useSession();
  if (bare) return <>{children}</>;

  // The homepage owns its visitor presentation and the member loading skeleton.
  // Keep main mounted when the session resolves so filters and requests survive.
  const visitor = pathname !== '/' && !isProtectedPath(pathname) && !session?.user?.id;
  return (
    <div className={`min-h-screen bg-[var(--paper)] ${visitor ? publicStyles.frame : ''}`}>
      {visitor ? <PublicHeader /> : <><DesktopNav /><MobileHeader title={title} /></>}
      <main className={visitor ? 'pb-10' : 'pt-14 pb-24 md:pb-10'}>{children}</main>
      {visitor ? <PublicFooter /> : <MobileBottomNav />}
    </div>
  );
}
