import { safeCallbackUrl } from './auth-callback-url';

export const PREVIEW_SOURCES = {
  home: 'event-preview',
  calendar: 'calendar-preview',
  topic: 'topic-preview',
} as const;
export type PreviewSource = keyof typeof PREVIEW_SOURCES;

export function previewSource(value: unknown): PreviewSource | undefined {
  return value === 'home' || value === 'calendar' || value === 'topic' ? value : undefined;
}

/** Only directory destinations and the nonce-validated Save handoff use this return route. */
export function previewDestination(raw: string | null): string {
  const target = safeCallbackUrl(raw);
  const path = target.split(/[?#]/, 1)[0];
  return path === '/' || path === '/calendar' || path === '/complete-save' || /^\/topics\/[\w-]+$/.test(path)
    ? target : '/';
}

export function previewReturnHref(source: PreviewSource, returnTo: string): string {
  return '/preview-return?' + new URLSearchParams({
    from: PREVIEW_SOURCES[source], returnTo: previewDestination(returnTo),
  });
}
