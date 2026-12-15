'use client';

import { useEffect, useRef } from 'react';
import { useSession } from 'next-auth/react';
import { reportGuestActivity } from '@/lib/guest-preview/discovery';

/** Count a mounted, visible guest directory once. Prefetches never mount it. */
export default function GuestDirectoryView() {
  const { status } = useSession();
  const counted = useRef(false);
  useEffect(() => {
    if (status !== 'unauthenticated' || counted.current) return;
    function count() {
      if (document.visibilityState !== 'visible' || counted.current) return;
      counted.current = true;
      reportGuestActivity('directoryViews');
    }
    count();
    if (counted.current) return;
    document.addEventListener('visibilitychange', count);
    return () => document.removeEventListener('visibilitychange', count);
  }, [status]);
  return null;
}
