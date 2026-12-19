import { createHash } from 'node:crypto';

interface CatalogueCheck {
  status?: number;
  /** Undefined on failure, an empty list or an incomplete response. */
  listed?: boolean;
  /** For the chat request only. Do not log catalogue IDs. */
  alternative?: string;
}

// Only stable, versioned aliases on the same Claude tier are interchangeable.
// Exclude Opus, previews, "latest", custom deployments and unfamiliar prefixes.
function stableClaude(id: string) {
  const match = /^(?:anthropic\/)?claude-(sonnet|haiku)-([3-9])(?:[-.](\d{1,2}))?(?:-(20\d{6}))?$/.exec(id);
  if (!match) return;
  return { id, tier: match[1], version: +match[2] * 100 + Number(match[3] ?? 0), date: Number(match[4] ?? 0) };
}

export function supportsGatewayFallback(model: string): boolean {
  return !!stableClaude(model);
}

export async function queryCatalogue(baseUrl: string, key: string, model: string, signal?: AbortSignal): Promise<CatalogueCheck> {
  try {
    const url = new URL(baseUrl);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return {};
    url.pathname = url.pathname.replace(/\/+$/, '') + '/models';
    const response = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${key}` }, redirect: 'error', signal: signal ?? AbortSignal.timeout(15_000),
    });
    const { status } = response;
    if (!response.ok) return { status };
    const body = await response.json();
    if (!Array.isArray(body?.data) || !body.data.length || body.has_more || body.next ||
        !body.data.every((row: { id?: unknown }) => typeof row?.id === 'string' && row.id.trim())) {
      return { status };
    }
    const ids: string[] = body.data.map((row: { id: string }) => row.id);
    if (ids.includes(model)) return { status, listed: true };
    const configured = stableClaude(model);
    const replacement = configured && ids.map(stableClaude)
      .flatMap(candidate => candidate?.tier === configured.tier ? [candidate] : [])
      .sort((a, b) => b.version - a.version || b.date - a.date)[0];
    return { status, listed: false, alternative: replacement?.id };
  } catch {
    return {};
  }
}

// Keep each account's result separate without retaining raw keys in the cache.
export function gatewayConfigId(baseUrl: string, key: string, model: string): string {
  return createHash('sha256').update(JSON.stringify([baseUrl, key, model])).digest('hex');
}

const checks = new Map<string, Promise<CatalogueCheck>>();

/** One lookup per configuration, also shared with the read-only diagnostic. */
export function checkGatewayCatalogue(baseUrl: string, key: string, model: string): Promise<CatalogueCheck> {
  const id = gatewayConfigId(baseUrl, key, model);
  let check = checks.get(id);
  if (!check) {
    check = queryCatalogue(baseUrl, key, model);
    checks.set(id, check);
  }
  return check;
}
