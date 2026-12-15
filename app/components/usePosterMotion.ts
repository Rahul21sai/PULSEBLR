'use client';

import { useRef, type PointerEvent } from 'react';

const media = '(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)';

/** Only the hovered poster needs a frame, even in an infinite event grid. */
export function usePosterMotion() {
  const frame = useRef<number | null>(null);

  function rest({ currentTarget }: PointerEvent<HTMLElement>) {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    currentTarget.style.removeProperty('--pitch');
    currentTarget.style.removeProperty('--yaw');
    currentTarget.style.removeProperty('--shine');
  }

  function move({ currentTarget, pointerType, clientX, clientY }: PointerEvent<HTMLElement>) {
    if (pointerType === 'touch' || frame.current !== null || !matchMedia(media).matches) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      if (!currentTarget.isConnected || !currentTarget.matches(':hover')) return;
      const rect = currentTarget.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = Math.max(-.5, Math.min(.5, (clientX - rect.left) / rect.width - .5));
      const y = Math.max(-.5, Math.min(.5, (clientY - rect.top) / rect.height - .5));
      currentTarget.style.setProperty('--pitch', (-4 * y).toFixed(2) + 'deg');
      currentTarget.style.setProperty('--yaw', (5 * x).toFixed(2) + 'deg');
      currentTarget.style.setProperty('--shine', (50 + 80 * x).toFixed(1) + '%');
    });
  }

  return { onPointerMove: move, onPointerLeave: rest, onPointerCancel: rest };
}
