import { isExchangeToken } from '../cards/exchange-token';

export interface PulseblrCardRef { token: string; eventToken?: string }

export function cardResolutionPath(ref: PulseblrCardRef): string {
  return `/api/card/${encodeURIComponent(ref.token)}${ref.eventToken !== undefined ? `?event=${encodeURIComponent(ref.eventToken)}` : ''}`;
}

/** Match the literal scanned authority before decoding any capability or building a local route. */
function trustedScanUrl(raw: string, trustedOrigin: string): URL | null {
  if (/[\s\\%]/.test(raw) || !/^https?:\/\/[^/?#@]+\//.test(raw)) return null;
  try {
    const trusted = new URL(trustedOrigin);
    const url = new URL(raw);
    return ['http:', 'https:'].includes(trusted.protocol) &&
      !trusted.username && !trusted.password && trusted.pathname === '/' && !trusted.search && !trusted.hash &&
      !url.username && !url.password && url.origin === trusted.origin ? url : null;
  } catch {
    return null;
  }
}

export function parsePulseblrCardUrl(raw: string, trustedOrigin: string): PulseblrCardRef | null {
  const match = /^https?:\/\/[^/?#@]+\/c\/([A-Za-z0-9_-]{22})(?:\?event=([A-Za-z0-9_-]{22}))?$/.exec(raw);
  if (!match || !trustedScanUrl(raw, trustedOrigin)) return null;
  return { token: match[1], ...(match[2] ? { eventToken: match[2] } : {}) };
}

/** Only the canonical, first-party invite can take the scanner to an exchange review. */
export function parsePulseblrExchangePath(raw: string, trustedOrigin: string): string | null {
  const match = /^https?:\/\/[^/?#@]+\/exchange\/([A-Za-z0-9_-]+)$/.exec(raw);
  if (!match || !isExchangeToken(match[1]) || !trustedScanUrl(raw, trustedOrigin)) return null;
  return `/exchange/${match[1]}`;
}
