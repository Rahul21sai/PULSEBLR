import { coerceLinkedInInput } from '../scan/linkedin';
import type { CardLink } from '../contacts/types';

export const MAX_CARD_LINKS = 20;
export const MAX_CARD_LINK_LABEL = 60;

export const CARD_CONTEXT_TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export function isCardContextToken(value: unknown): value is string {
  return typeof value === 'string' && CARD_CONTEXT_TOKEN_PATTERN.test(value);
}

export interface CardPresentationInput {
  folderId: string;
  enabled?: boolean;
  headline?: string;
  photoUrl?: string;
  eventLabel?: string;
}

export interface CardInput {
  cardStyle?: 'jade' | 'ink' | 'ivory';
  location?: string;
  allowGuestReplies?: boolean;
  displayName?: string;
  headline?: string;
  company?: string;
  role?: string;
  linkedin?: string;
  instagram?: string;
  links?: CardLink[];
  x?: string;
  github?: string;
  website?: string;
  email?: string;
  phone?: string;
  photoUrl?: string;
  revealPhone?: boolean;
  enabled?: boolean;
  rotate?: boolean;
  activeFolderId?: string | null;
  presentation?: CardPresentationInput;
}

type InputResult = { ok: true; value: CardInput } | { ok: false; error: string };

export function normalizePhotoUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const raw = value.trim();
  if (!raw || raw.length > 2048 || /[\u0000-\u0020\u007f\\#]/.test(raw)) return undefined;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (url.protocol !== 'https:' || url.username || url.password) return undefined;
    if (!host.includes('.') || !/^[a-z0-9.-]+$/.test(host) || /^[\d.]+$/.test(host)) return undefined;
    if (host.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) return undefined;
    if (/(?:^|\.)(?:localhost|local|internal|lan|home|invalid|test)$/.test(host)) return undefined;
    if (!/[a-z]/.test(host.split('.').at(-1) ?? '')) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasRejectedControls(value: string, bio: boolean): boolean {
  return bio ? /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]/.test(value) : /[\u0000-\u001f\u007f]/.test(value);
}

export function normalizeCardLink(value: string): string | undefined {
  if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u001f\u007f\\]/.test(value)) return undefined;
  try {
    const url = new URL(value.trim());
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
      ? url.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

export function normalizeInstagramHandle(value: unknown): string | undefined {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f\\]/.test(value)) return undefined;
  let raw = value.trim();
  if (/^(?:www\.)?instagram\.com\//i.test(raw)) raw = `https://${raw}`;
  if (/^https?:\/\//i.test(raw)) {
    const safe = normalizeCardLink(raw);
    if (!safe) return undefined;
    const url = new URL(safe);
    if (!['instagram.com', 'www.instagram.com'].includes(url.hostname.toLowerCase())) return undefined;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length !== 1 || ['p', 'reel', 'reels', 'stories', 'accounts', 'explore', 'direct'].includes(parts[0].toLowerCase())) return undefined;
    try { raw = decodeURIComponent(parts[0]); } catch { return undefined; }
  }
  raw = raw.replace(/^@/, '').toLowerCase();
  return /^[a-z0-9._]{1,30}$/.test(raw) && !raw.startsWith('.') && !raw.endsWith('.') && !raw.includes('..') ? raw : undefined;
}

export function normalizeNamedCardLink(value: unknown): CardLink | undefined {
  if (!record(value) || typeof value.label !== 'string' || typeof value.url !== 'string') return undefined;
  if (/[\u0000-\u001f\u007f]/.test(value.label)) return undefined;
  const label = value.label.trim();
  const url = normalizeCardLink(value.url);
  return label && label.length <= MAX_CARD_LINK_LABEL && url ? { label, url } : undefined;
}

function handle(value: string, domain: 'x.com' | 'github.com'): string | undefined {
  let raw = value;
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      const host = url.hostname.replace(/^www\./, '');
      if (url.username || url.password || ![domain, ...(domain === 'x.com' ? ['twitter.com'] : [])].includes(host)) return undefined;
      raw = url.pathname.replace(/^\/+|\/+$/g, '');
    } catch { return undefined; }
  }
  raw = raw.replace(/^@/, '');
  return /^[a-z0-9_-]{1,100}$/i.test(raw) ? raw : undefined;
}

export function parseCardInput(body: unknown): InputResult {
  const invalid = (field: string): InputResult => ({ ok: false, error: `Invalid ${field}` });
  if (!record(body)) return invalid('card body');
  const limits = { displayName: 120, headline: 200, company: 120, role: 120, linkedin: 2048, instagram: 2048,
    location: 80, x: 2048, github: 2048, website: 2048, email: 254, phone: 60, photoUrl: 2048 } as const;
  const allowed = new Set([...Object.keys(limits), 'cardStyle', 'allowGuestReplies', 'enabled', 'revealPhone', 'rotate', 'activeFolderId', 'presentation', 'links']);
  if (Object.keys(body).some(key => !allowed.has(key))) return invalid('card field');
  const value: CardInput = {};
  for (const key of Object.keys(limits) as Array<keyof typeof limits>) {
    if (!(key in body)) continue;
    if (typeof body[key] !== 'string') return invalid(key);
    if (hasRejectedControls(body[key], key === 'headline')) return invalid(key);
    const text = body[key].trim();
    if (text.length > limits[key]) return invalid(key);
    let normalized = text;
    if (text && key === 'photoUrl') {
      normalized = normalizePhotoUrl(text) ?? '';
      if (!normalized) return invalid(key);
    }
    if (text && key === 'website') {
      normalized = normalizeCardLink(text) ?? '';
      if (!normalized) return invalid(key);
    }
    if (text && key === 'linkedin') {
      normalized = coerceLinkedInInput(text)?.url ?? '';
      if (!normalized) return invalid(key);
    }
    if (text && key === 'instagram') {
      normalized = normalizeInstagramHandle(body[key]) ?? '';
      if (!normalized) return invalid(key);
    }
    if (text && (key === 'github' || key === 'x')) {
      normalized = handle(text, key === 'x' ? 'x.com' : 'github.com') ?? '';
      if (!normalized) return invalid(key);
    }
    if (text && key === 'email') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return invalid(key);
      normalized = text.toLowerCase();
    }
    value[key] = normalized;
  }
  if ('links' in body) {
    if (!Array.isArray(body.links) || body.links.length > MAX_CARD_LINKS) return invalid('links');
    const links: CardLink[] = [];
    for (const entry of body.links) {
      const link = normalizeNamedCardLink(entry);
      if (!link || !record(entry) || Object.keys(entry).some(key => !['label', 'url'].includes(key))) return invalid('links');
      links.push(link);
    }
    value.links = links;
  }
  if ('cardStyle' in body) {
    if (body.cardStyle !== 'jade' && body.cardStyle !== 'ink' && body.cardStyle !== 'ivory') return invalid('cardStyle');
    value.cardStyle = body.cardStyle;
  }
  for (const key of ['enabled', 'revealPhone', 'allowGuestReplies', 'rotate'] as const) {
    if (!(key in body)) continue;
    if (typeof body[key] !== 'boolean') return invalid(key);
    value[key] = body[key];
  }
  if ('activeFolderId' in body) {
    if (body.activeFolderId !== null && (typeof body.activeFolderId !== 'string' || !/^[a-f\d]{24}$/i.test(body.activeFolderId))) return invalid('activeFolderId');
    value.activeFolderId = typeof body.activeFolderId === 'string' ? body.activeFolderId.toLowerCase() : null;
  }
  if ('presentation' in body) {
    const source = body.presentation;
    if (!record(source) || typeof source.folderId !== 'string' || !/^[a-f\d]{24}$/i.test(source.folderId)) return invalid('presentation.folderId');
    if (Object.keys(source).some(key => !['folderId', 'enabled', 'headline', 'photoUrl', 'eventLabel'].includes(key))) return invalid('presentation field');
    const presentation: CardPresentationInput = { folderId: source.folderId.toLowerCase() };
    if ('enabled' in source) {
      if (typeof source.enabled !== 'boolean') return invalid('presentation.enabled');
      presentation.enabled = source.enabled;
    }
    for (const key of ['headline', 'photoUrl', 'eventLabel'] as const) {
      if (!(key in source)) continue;
      if (typeof source[key] !== 'string') return invalid(`presentation.${key}`);
      if (hasRejectedControls(source[key], key === 'headline')) return invalid(`presentation.${key}`);
      const text = source[key].trim();
      const max = key === 'photoUrl' ? 2048 : key === 'headline' ? 200 : 120;
      if (text.length > max) return invalid(`presentation.${key}`);
      if (key === 'photoUrl' && text && !normalizePhotoUrl(text)) return invalid('presentation.photoUrl');
      presentation[key] = key === 'photoUrl' && text ? normalizePhotoUrl(text) : text;
    }
    value.presentation = presentation;
  }
  return { ok: true, value };
}
