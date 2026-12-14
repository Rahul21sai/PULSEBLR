import venues from './bengaluru-venues.json';

export interface BengaluruVenue {
  name: string;
  area: string;
  kind: string;
  url: string;
  aliases?: string[];
  rooms?: string[];
}

export const BENGALURU_VENUES: BengaluruVenue[] = venues;
