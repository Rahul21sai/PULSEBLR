import { dayKeyIST } from '../format';

/**
 * Named engineering programmes with first-party publishing evidence. A calendar,
 * venue or sponsor is a discovery hint, not evidence that an event is the series.
 * These rules classify an edition after intake, never approve it for publication.
 */
interface Series {
  name: RegExp;
  hosts: string[];
  community?: boolean;
}

const SERIES: Series[] = [
  { name: /\b(?:bengaluru|bangalore) tech summit\b/i, hosts: ['bengalurutechsummit.com'] },
  { name: /\b3d printxpo india\b/i, hosts: ['3dprintxpo.com'] },
  { name: /\bindia invents i2 expo\b/i, hosts: ['indiainventsexpo.com'] },
  { name: /\bfirst technical colloquium\b/i, hosts: ['first.org'] },
  { name: /\bai (?:developers['’]? conference|devcon) india\b/i, hosts: ['aidevcon.in'] },
  { name: /\b(?:machine learning developers summit|mlds)\b/i, hosts: ['mlds.analyticsindiamag.com'] },
  { name: /\bdata engineering summit\b/i, hosts: ['des.analyticsindiamag.com'] },
  { name: /\bgitex ai india\b/i, hosts: ['gitex-india.com'] },
  { name: /\b(?:aws (?:global )?summit|re:invent)\b/i, hosts: ['aws.amazon.com', 'reinvent.awsevents.com'] },
  { name: /\b(?:frontier tour|microsoft (?:ai tour|ignite))\b/i,
    hosts: ['frontiertour.microsoft.com', 'aitour.microsoft.com', 'ignite.microsoft.com', 'microsoft.com', 'msevents.microsoft.com'] },
  { name: /\b(?:atlassian )?team(?:\s*['’]?\d{2,4})? (?:for builders|on tour)\b/i,
    hosts: ['atlassian.com', 'events.atlassian.com'] },
  { name: /\b(?:grace hopper celebration|ghci)\b/i, hosts: ['ghci.anitabindia.org', 'anitabindia.org', 'ghc.anitab.org'] },
  { name: /\b(?:vlsid|international conference on vlsi design)\b/i, hosts: ['vlsid.org'] },
  { name: /\bai builder summit\b/i, hosts: ['ai-builder-summit.thegenacademy.com'] },
  { name: /\bai india expo\b/i, hosts: ['aiindiaexpo.com'] },
  { name: /\bchipcon india expo\b/i, hosts: ['chipconindiaexpo.com'] },
  { name: /\b(?:dcc|data cent(?:re|er)s? (?:&|and) cloud) india expo\b/i, hosts: ['dccindiaexpo.com'] },
  { name: /\b(?:nvidia )?gtc\b/i, hosts: ['nvidia.com', 'gtc.nvidia.com'] },
  { name: /\bgoogle cloud (?:summit|next)\b/i, hosts: ['cloud.google.com', 'cloudonair.withgoogle.com'] },
  { name: /\b(?:google i\/o|i\/?o connect)\b/i, hosts: ['io.google', 'developers.google.com', 'io.google.com'] },
  { name: /\bred hat summit\b/i, hosts: ['redhat.com', 'events.redhat.com'] },
  { name: /\b(?:ibm )?techxchange\b/i, hosts: ['ibm.com', 'events.ibm.com'] },
  { name: /\bsnowflake (?:world tour|summit)\b/i, hosts: ['snowflake.com', 'events.snowflake.com'] },
  { name: /\bgithub universe\b/i, hosts: ['githubuniverse.com'] },
  { name: /\boracle (?:ai world|cloudworld)\b/i, hosts: ['oracle.com'] },
  { name: /\bsap teched\b/i, hosts: ['sap.com', 'events.sap.com'] },
  { name: /\bcisco live\b/i, hosts: ['cisco.com', 'ciscolive.com'] },
  { name: /\b(?:data \+ ai (?:summit|world tour)|data intelligence day)\b/i, hosts: ['databricks.com'] },
  { name: /\bmongodb\.local\b/i, hosts: ['mongodb.com', 'events.mongodb.com'] },
  { name: /\bzenith live\b/i, hosts: ['zscaler.com', 'info.zscaler.com'] },
  { name: /\b(?:splunk )?\.?conf (?:unpacked|go)\b/i, hosts: ['splunk.com', 'discover.splunk.com'] },
  { name: /\bcold ?fusion(?: india)? hackathon\b/i, hosts: ['coldfusion.adobe.com', 'adobe-cold-fusion-india-hackathon2027.meetus.adobeevents.com'] },
  { name: /\b(?:practitioner huddles?|risk to readiness)\b/i, hosts: ['rubrik.com'], community: true },
  { name: /\bcockroach(?: labs)? connect\b/i, hosts: ['cockroachlabs.com'], community: true },
  { name: /\bni intelligent engineering\b/i, hosts: ['vvdntools.com', 'ni.com'], community: true },
];

const SIDE_EVENT = /\b(?:recap|after[- ]?party|debrief|study group|unofficial|pre[- ]?event|highlights|takeaways|extended|replay|webinar|meet[- ]?up|user group|sponsored by|powered by|satellite event|side event|meet us at)\b/i;
const WATCH_PARTY = /\b(?:watch(?:ing)?[- ]?(?:part(?:y|ies)|along|& build|and build)|viewing party)\b/i;
const RESTRICTED = /\b(?:invit(?:e|ation)[ -]only|by invitation|private (?:event|dinner|roundtable)|closed[- ]door|(?:employees?|members?|partners?|customers?|staff|internal)[ -]only|internal event|online[- ]only|virtual[- ]only)\b/i;
const UNAVAILABLE = /\b(?:sold[- ]out|fully booked|registrations? (?:(?:is|are) )?closed|cancelled|canceled|postponed|waitlist[- ]only|register (?:your )?interest|collecting (?:visitor )?interest)\b/i;

interface SeriesInput {
  title: string;
  description: string;
  sourceUrl?: string;
  rawFormat?: string;
  soldOut?: boolean;
  city?: string;
  startDateTime?: Date;
}

// https://developersummit.com/ paused the Apr 27–30 Bengaluru edition. The
// old organizer JSON-LD started a day early (see scrapers/core/event-match.ts).
export function cancelledGidsEdition(input: Pick<SeriesInput, 'title' | 'city' | 'startDateTime'>): boolean {
  if (!/\b(?:gids|great (?:indian|international) developer summit)\b/i.test(input.title)) return false;
  if (input.city && !/\b(?:bengaluru|bangalore|blr)\b/i.test(input.city)) return false;
  if (!input.startDateTime || !Number.isFinite(+input.startDateTime)) return /\b2027\b/.test(input.title);
  const day = dayKeyIST(input.startDateTime);
  return day >= '2027-04-26' && day <= '2027-04-30';
}

/** 'excluded' vetoes flagship promotion. An unrelated event can use the generic rules. */
export function technicalSeries(input: SeriesInput): 'flagship' | 'community' | 'excluded' | undefined {
  const text = input.title + ' ' + input.description;
  if (input.soldOut || input.rawFormat === 'online' || cancelledGidsEdition(input) ||
      SIDE_EVENT.test(input.title) || WATCH_PARTY.test(text) || RESTRICTED.test(text) || UNAVAILABLE.test(text)) {
    return 'excluded';
  }
  const series = SERIES.find(entry => entry.name.test(input.title));
  if (!series) return;
  if (!input.sourceUrl) return 'excluded';
  try {
    const url = new URL(input.sourceUrl);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !series.hosts.includes(url.hostname.replace(/^www\./, ''))) return 'excluded';
    return series.community ? 'community' : 'flagship';
  } catch {
    return 'excluded';
  }
}
