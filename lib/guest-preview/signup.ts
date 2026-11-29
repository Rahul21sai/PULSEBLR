import { PREVIEW_SOURCES } from '@/lib/preview-return';

/** Recognize only the local return page used by the preview's Google and Save buttons. */
export function isPreviewSignupCallback(value: string | undefined, origin: string): boolean {
  if (!value) return false;
  try {
    const target = new URL(value, origin);
    const from = target.searchParams.get('from');
    return target.origin === new URL(origin).origin && target.pathname === '/preview-return' &&
      Object.values(PREVIEW_SOURCES).some(source => source === from);
  } catch {
    return false;
  }
}
