'use client';

import { useState } from 'react';
import { monogram } from '@/lib/format';
import { normalizePhotoUrl } from '@/lib/cards/input';
import { cn } from '@/lib/cn';

export default function PersonPortrait({ name, photoUrl, className }: {
  name: string;
  photoUrl?: string | null;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const src = normalizePhotoUrl(photoUrl);
  return (
    <span aria-hidden="true" className={cn('relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden bg-[var(--paper)] text-[15px] text-[var(--ink-2)]', className)}>
      <span style={{ fontFamily: 'var(--font-serif)' }}>{monogram(name)}</span>
      {src && src !== failedUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" referrerPolicy="no-referrer" loading="lazy" className="absolute inset-0 h-full w-full object-cover" onError={() => setFailedUrl(src)} />
      )}
    </span>
  );
}
