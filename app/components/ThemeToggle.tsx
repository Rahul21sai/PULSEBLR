'use client';

import { useEffect } from 'react';

const storageKey = 'pulseblr:theme';

function applyTheme(light: boolean) {
  const root = document.documentElement;
  root.dataset.theme = light ? 'light' : 'dark';
  document.querySelector('meta[name="theme-color"]')?.setAttribute(
    'content', getComputedStyle(root).getPropertyValue('--paper').trim()
  );
}

export default function ThemeToggle() {
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) applyTheme(event.newValue === 'light');
    };
    applyTheme(document.documentElement.dataset.theme === 'light');
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  return (
    <button type="button" className="theme-toggle pressable" onClick={() => {
      const light = document.documentElement.dataset.theme !== 'light';
      applyTheme(light);
      try {
        localStorage.setItem(storageKey, light ? 'light' : 'dark');
      } catch { /* Storage can be blocked. The in-page preference still works. */ }
    }}>
      <span className="theme-sun" title="Switch to light theme">
        <span className="sr-only">Switch to light theme</span>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
        </svg>
      </span>
      <span className="theme-moon" title="Switch to dark theme">
        <span className="sr-only">Switch to dark theme</span>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
          <path d="M20.9 13A9 9 0 1 1 11 3.1 7 7 0 0 0 20.9 13Z" />
        </svg>
      </span>
    </button>
  );
}
