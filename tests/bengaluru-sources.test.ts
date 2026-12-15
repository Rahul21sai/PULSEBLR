import { describe, expect, it } from 'vitest';
import { BENGALURU_COMPANIES, lookupCompany } from '../lib/companies/bengaluru';
import { companySlug } from '../lib/companies/registry';
import employers from '../lib/companies/local-employers.json';
import { COMMUNITY_CALENDARS, COMMUNITY_MEETUP_GROUPS } from '../lib/scrapers/community-calendars';
import { acceptsMeetupOccurrence, SEED_MEETUP_GROUPS } from '../lib/scrapers/adapters/meetup';
import { readEdition, resolveFocus } from '../lib/scrapers/adapters/flagship';

describe('Bengaluru company and community sources', () => {
  it('retains every local employer reference and one canonical search target per name', () => {
    const hosts = new Map(BENGALURU_COMPANIES.map(row => [companySlug(row.name), row]));
    expect(hosts.size).toBe(BENGALURU_COMPANIES.length);
    for (const row of employers) {
      const company = hosts.get(companySlug(row.name));
      expect(company, row.name).toMatchObject({ evidence: row.url, presence: row.presence });
    }
  });

  it('keeps company and chapter calendars separate and includes focused groups in full runs', () => {
    expect(lookupCompany('Atlassian')?.calendar).toBe('https://www.atlassian.com/company/events');
    const chapters = COMMUNITY_CALENDARS.map(c => c.url);
    expect(chapters).toContain('https://ace.atlassian.com/bangalore/');
    expect(chapters).toContain('https://trailblazercommunitygroups.com/salesforce-admin-group-bengaluru-india/');
    expect(new Set(chapters).size).toBe(chapters.length);
    for (const slug of COMMUNITY_MEETUP_GROUPS) {
      expect(SEED_MEETUP_GROUPS.filter(group => group === slug), slug).toHaveLength(1);
    }
  });

  it('applies chapter venue and admission checks to new user groups', () => {
    const event = {
      title: 'Platform engineering', venue: 'BIEC', city: 'Bengaluru', rawFormat: 'offline' as const,
      source: 'meetup', sourceUrl: 'https://www.meetup.com/microsoft-365ug/events/1/',
      description: 'Cloud engineering', startDateTime: new Date('2027-01-01'),
    };
    for (const slug of ['microsoft-365ug', 'browserstack-meetup-group-bengaluru', 'gittogether-bengaluru']) {
      expect(acceptsMeetupOccurrence(slug, event)).toBe(true);
      expect(acceptsMeetupOccurrence(slug, { ...event, city: 'Pune' })).toBe(false);
      expect(acceptsMeetupOccurrence(slug, { ...event, venue: 'TBA' })).toBe(false);
      expect(acceptsMeetupOccurrence(slug, { ...event, soldOut: true })).toBe(false);
      expect(acceptsMeetupOccurrence(slug, { ...event, rawFormat: 'online' })).toBe(false);
    }
  });

  it('tracks producers without treating agency case studies as calendars', () => {
    expect(resolveFocus('AIM Media House')).toEqual({ company: 'Analytics India Magazine' });
    expect(lookupCompany('AIM Media House')?.calendar).toBe('https://aim.media/discover-events');
    expect(lookupCompany('Younion Brand Experiences')).toMatchObject({
      name: 'Younion', website: 'https://www.younion.live/our-work', calendar: undefined,
    });
  });

  it('resolves AIM’s publisher reference only on approved edition sites with a physical venue', () => {
    function parse(url: string, venue: string) {
      const data = {
        '@type': 'Event', name: 'Data Engineering Summit', startDate: '2027-05-13',
        organizer: { '@id': 'https://aim.media/#organization' }, url,
        location: { name: venue, address: { addressLocality: 'Bengaluru' } },
      };
      return readEdition('<script type="application/ld+json">' + JSON.stringify(data) + '</script>',
        url, new Date('2026-12-15'));
    }
    const hall = 'NIMHANS Convention Centre';
    expect(parse('https://des.analyticsindiamag.com/', hall)[0]?.organizer).toBe('AIM Media House');
    expect(parse('https://aim.media/discover-events/2027', 'Bengaluru')).toEqual([]);
    expect(parse('https://aim.media.example.com/', hall)).toEqual([]);
  });
});
