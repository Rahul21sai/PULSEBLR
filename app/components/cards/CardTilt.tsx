'use client';

import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import styles from './CardTilt.module.css';

type CardTiltProps = {
  as?: 'li' | 'div' | 'article';
  children: ReactNode;
  className: string;
  'data-stock'?: string;
};

// Reuse the layout element itself. Only the card under the pointer needs a frame.
export default function CardTilt({ as: Surface = 'div', children, className, ...attributes }: CardTiltProps) {
  const frame = useRef<number | null>(null);

  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
  }, []);

  function reset(event: PointerEvent<HTMLElement>) {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    const card = event.currentTarget;
    delete card.dataset.tilting;
    for (const name of ['--turn-x', '--turn-y', '--shine-x', '--shine-y']) card.style.removeProperty(name);
  }

  function tilt(event: PointerEvent<HTMLElement>) {
    if (!event.isPrimary || event.pointerType === 'touch' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const { currentTarget: card, clientX, clientY } = event;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      if (!card.isConnected) return;
      const rect = card.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const y = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
      // Keep the outer edges of a wide featured ticket as steady as a business card.
      const strength = Math.min(1, 420 / card.offsetWidth);
      card.style.setProperty('--turn-x', (0.5 - y) * 7 * strength + 'deg');
      card.style.setProperty('--turn-y', (x - 0.5) * 9 * strength + 'deg');
      card.style.setProperty('--shine-x', x * 100 + '%');
      card.style.setProperty('--shine-y', y * 100 + '%');
      card.dataset.tilting = 'true';
    });
  }

  return <Surface {...attributes} className={className + ' ' + styles.tilt} onPointerMove={tilt}
    onPointerLeave={reset} onPointerCancel={reset}>
    {children}
  </Surface>;
}
