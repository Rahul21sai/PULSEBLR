import type { MyCardDTO, PublicCardDTO } from '../contacts/types';
import { isCardContextToken } from './input';
import { projectPublicCard } from './public-card';

export function cardContextUrl(baseURL: string, eventToken: string): string | null {
  if (!isCardContextToken(eventToken)) return null;
  try {
    const url = new URL(baseURL);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash ||
      !/^\/c\/[A-Za-z0-9_-]{16,128}$/.test(url.pathname)) return null;
    url.searchParams.set('event', eventToken);
    return url.toString();
  } catch { return null; }
}

export function eventTokenFromCardUrl(value?: string | null): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    const tokens = url.searchParams.getAll('event');
    if (tokens.length !== 1 || [...url.searchParams.keys()].some(key => key !== 'event') || url.hash) return undefined;
    const token = tokens[0];
    url.search = '';
    return cardContextUrl(url.toString(), token) === value ? token : undefined;
  } catch { return undefined; }
}

export function selectCardShare(card: MyCardDTO, eventToken?: string): { url: string; card: PublicCardDTO } | null {
  if (!card.enabled || !card.url) return null;
  const url = eventToken === undefined ? card.url : cardContextUrl(card.url, eventToken);
  if (!url) return null;
  const selected = eventToken !== undefined
    ? card.presentations?.find(item => item.url === url && item.enabled && !item.archived)
    : undefined;
  if (eventToken !== undefined && !selected) return null;
  const dto = projectPublicCard({ name: card.displayName, googleId: 'owner-preview', card }, selected ? {
    _id: selected.folderId, userId: 'owner-preview', cardPresentation: { ...selected, publicToken: eventToken },
  } : undefined, eventToken);
  return dto ? { url, card: dto } : null;
}
