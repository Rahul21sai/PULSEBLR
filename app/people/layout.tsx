'use client';

import { useSession } from 'next-auth/react';
import { type ReactNode } from 'react';
import { NoteDrafts } from './NoteDrafts';

export default function PeopleLayout({ children }: { children: ReactNode }) {
  const { data } = useSession();
  return <NoteDrafts key={data?.user?.id}>{children}</NoteDrafts>;
}
