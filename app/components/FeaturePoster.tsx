'use client';

import { useEffect, useRef, useState } from 'react';
import { dateBlockIST, dayKeyIST } from '@/lib/format';
import styles from './FeaturePoster.module.css';

/** The artwork moves independently from the title, metadata and controls. */
export default function FeaturePoster({ title, date, imageUrl, className = '' }: {
  title: string;
  date: string;
  imageUrl?: string | null;
  className?: string;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState<string>();
  const { day, month } = dateBlockIST(date);

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const media = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
    let visible = false;
    let frame = 0;

    function rest() {
      cancelAnimationFrame(frame);
      frame = 0;
      element?.style.removeProperty('--pitch');
      element?.style.removeProperty('--yaw');
      element?.style.removeProperty('--shine');
    }

    function move(event: PointerEvent) {
      if (!element || frame || event.pointerType === 'touch') return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const rect = element.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const x = Math.max(-.5, Math.min(.5, (event.clientX - rect.left) / rect.width - .5));
        const y = Math.max(-.5, Math.min(.5, (event.clientY - rect.top) / rect.height - .5));
        element.style.setProperty('--pitch', (-4 * y).toFixed(2) + 'deg');
        element.style.setProperty('--yaw', (5 * x).toFixed(2) + 'deg');
        element.style.setProperty('--shine', (50 + 80 * x).toFixed(1) + '%');
      });
    }

    function sync() {
      if (!element) return;
      if (media.matches && visible && !document.hidden) {
        element.addEventListener('pointermove', move, { passive: true });
      } else {
        element.removeEventListener('pointermove', move);
        rest();
      }
    }

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(element);
    element.addEventListener('pointerleave', rest);
    element.addEventListener('pointercancel', rest);
    window.addEventListener('blur', rest);
    media.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      observer.disconnect();
      rest();
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerleave', rest);
      element.removeEventListener('pointercancel', rest);
      window.removeEventListener('blur', rest);
      media.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  return (
    <div className={`${styles.stage} ${className}`} ref={stage} data-feature-poster="">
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
