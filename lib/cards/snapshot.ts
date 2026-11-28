import { MAX_CARD_LINKS, normalizeInstagramHandle, normalizeNamedCardLink, normalizePhotoUrl } from './input';
import type { CardLink } from '../contacts/types';

export interface CardSnapshot {
  photoUrl?: string;
  bio?: string;
  eventLabel?: string;
  instagram?: string;
  links?: CardLink[];
}

export function readCardSnapshot(input: unknown): CardSnapshot | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const record = input as Record<string, unknown>;
  const text = (key: string, max: number) =>
    typeof record[key] === 'string' ? record[key].trim().slice(0, max) || undefined : undefined;
  const photoUrl = normalizePhotoUrl(record.photoUrl);
  const bio = text('bio', 300);
  const eventLabel = text('eventLabel', 120);
  const instagram = normalizeInstagramHandle(record.instagram);
  const links = Array.isArray(record.links)
    ? record.links.slice(0, MAX_CARD_LINKS).flatMap(link => { const valid = normalizeNamedCardLink(link); return valid ? [valid] : []; })
    : [];
  if (!photoUrl && !bio && !eventLabel && !instagram && !links.length) return undefined;
  return { ...(photoUrl ? { photoUrl } : {}), ...(bio ? { bio } : {}), ...(eventLabel ? { eventLabel } : {}),
    ...(instagram ? { instagram } : {}), ...(links.length ? { links } : {}) };
}
