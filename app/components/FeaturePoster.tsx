'use client';

import { useState } from 'react';
import { usePosterMotion } from './usePosterMotion';
import { dateBlockIST, dayKeyIST } from '@/lib/format';
import styles from './FeaturePoster.module.css';

/** The artwork moves independently from the title, metadata and controls. */
export default function FeaturePoster({ title, date, imageUrl, className = '' }: {
  title: string;
  date: string;
  imageUrl?: string | null;
  className?: string;
}) {
  const motion = usePosterMotion();
  const [failed, setFailed] = useState<string>();
  const { day, month } = dateBlockIST(date);

  return (
    <div className={`${styles.stage} ${className}`} {...motion} data-feature-poster="">
      <div className={styles.print}>
        <div className={styles.city} aria-hidden="true" />
        {imageUrl && failed !== imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- public artwork spans many organizer CDNs
          <img key={imageUrl} className={styles.art} src={imageUrl} alt={title}
            ref={node => { if (node?.complete && !node.naturalWidth) setFailed(imageUrl); }}
            referrerPolicy="no-referrer" decoding="async" onError={() => setFailed(imageUrl)} />
        ) : (
          <span className={styles.imprint} aria-hidden="true">
            <span>{day}</span>
            <span>{month}<br />{dayKeyIST(date).slice(0, 4)}</span>
          </span>
        )}
      </div>
    </div>
  );
}
