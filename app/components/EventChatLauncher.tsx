'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';

const EventChat = dynamic(() => import('./EventChat'), { ssr: false });

export default function EventChatLauncher() {
  const path = usePathname();
  const { data, status } = useSession();
  const viewer = data?.user?.id;
  if (status !== 'authenticated' || !viewer) return null;
  if (!['/', '/events', '/companies', '/digest', '/topics'].includes(path) && !path.startsWith('/topics/')) return null;
  return <EventChat key={viewer} />;
}
