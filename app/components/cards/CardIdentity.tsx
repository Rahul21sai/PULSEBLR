'use client';

import { useState } from 'react';
import type { PublicCardDTO } from '@/lib/contacts/types';

export default function CardIdentity({ card, compact = false }: { card: PublicCardDTO; compact?: boolean }) {
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
  return (
    <div className="min-w-0 text-center">
      {card.photoUrl && failedPhoto !== card.photoUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={card.photoUrl} alt="" referrerPolicy="no-referrer" onError={() => setFailedPhoto(card.photoUrl ?? null)}
          className={`mx-auto mb-4 aspect-square object-cover ${compact ? 'h-16 w-16' : 'h-24 w-24'}`} width={compact ? 64 : 96} height={compact ? 64 : 96} />
      )}
      {card.eventLabel && <p className="ty-meta mb-2 break-words">{card.eventLabel}</p>}
      <h1 className={`${compact ? 'ty-section' : 'ty-h1'} break-words text-[var(--ink)]`}>{card.displayName}</h1>
      {(card.role || card.company) && <p className="ty-meta mt-[var(--s-2)] break-words">{[card.role, card.company].filter(Boolean).join(' · ')}</p>}
      {card.headline && <p className="mx-auto mt-2 max-w-[38ch] whitespace-pre-line break-words text-[13.5px] leading-relaxed text-[var(--ink-2)]">{card.headline}</p>}
    </div>
  );
}
