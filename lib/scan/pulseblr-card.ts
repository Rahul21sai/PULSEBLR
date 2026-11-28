export interface PulseblrCardRef { token: string; eventToken?: string }

export function cardResolutionPath(ref: PulseblrCardRef): string {
  return `/api/card/${encodeURIComponent(ref.token)}${ref.eventToken !== undefined ? `?event=${encodeURIComponent(ref.eventToken)}` : ''}`;
}

export function parsePulseblrCardUrl(raw: string, trustedOrigin: string): PulseblrCardRef | null {
  if (/[\s\\%]/.test(raw)) return null;
  const match = /^https?:\/\/[^/?#@]+\/c\/([A-Za-z0-9_-]{22})(?:\?event=([A-Za-z0-9_-]{22}))?$/.exec(raw);
  if (!match) return null;

  try {
    const trusted = new URL(trustedOrigin);
    const url = new URL(raw);
    if (
      !['http:', 'https:'].includes(trusted.protocol) ||
      trusted.username || trusted.password || trusted.pathname !== '/' || trusted.search || trusted.hash ||
      url.username || url.password || url.origin !== trusted.origin
    ) return null;
    return { token: match[1], ...(match[2] ? { eventToken: match[2] } : {}) };
  } catch {
    return null;
  }
}
