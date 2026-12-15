'use client';

import { useState } from 'react';
import CardTilt from './cards/CardTilt';
import { dateBlockIST, dayKeyIST } from '@/lib/format';
import styles from './FeaturePoster.module.css';

/** Inside a featured ticket the whole ticket already moves. */
export default function FeaturePoster({ title, date, imageUrl, className = '', embedded = false }: {
  title: string;
  date: string;
  imageUrl?: string | null;
  className?: string;
  embedded?: boolean;
}) {
  const Stage = embedded ? 'div' : CardTilt;
  const [failed, setFailed] = useState<string>();
  const { day, month } = dateBlockIST(date);

  return (
    <Stage className={`${styles.stage} ${className}`} data-feature-poster="">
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
    </Stage>
  );
}
