import { COMPANIES, companySlug } from './registry';
import localEmployers from './local-employers.json';

// Locating a firm in the city and finding an official calendar are independent checks.
export interface BengaluruCompany {
  name: string;
  aliases?: string[];
  website?: string;
  calendar?: string;
  presence?: string;
  evidence?: string;
}

const calendars: Record<string, string> = {
  'Acceldata': 'https://www.acceldata.io/events',
  'ADaSci': 'https://adasci.org/events',
  'Adobe': 'https://coldfusion.adobe.com/events/',
  'Algolia': 'https://www.algolia.com/events/',
  'Alteryx': 'https://www.alteryx.com/events',
  'Analytics India Magazine': 'https://aim.media/discover-events',
  'Amazon': 'https://aws.amazon.com/events/summits/',
  'Apple': 'https://developer.apple.com/events/view/upcoming-events?locations=Bengaluru',
  'Atlassian': 'https://www.atlassian.com/company/events',
  'BrowserStack': 'https://www.browserstack.com/events',
  'CIO&Leader': 'https://www.cioandleader.com/upcoming-events/',
  'Cisco': 'https://www.cisco.com/c/en/us/training-events/events.html',
  'Civo': 'https://www.civo.com/navigate/india',
  'ClickHouse': 'https://clickhouse.com/company/events',
  'Cockroach Labs': 'https://www.cockroachlabs.com/events/',
  'Confluent': 'https://www.confluent.io/events/',
  'Contentful': 'https://www.contentful.com/events/',
  'Data Security Council of India': 'https://www.dsci.in/events/',
  'Databricks': 'https://www.databricks.com/events',
  'Datadog': 'https://www.datadoghq.com/events/',
  'Docker': 'https://www.docker.com/events/',
  'EFY Group': 'https://www.efyexpo.com/',
  'Elastic': 'https://www.elastic.co/events/',
  'Forum of Incident Response and Security Teams': 'https://www.first.org/events/',
  'Fractal': 'https://fractal.ai/resource-hub/events/',
  'Freshworks': 'https://www.freshworks.com/events/',
  'GitHub': 'https://github.com/resources/events',
  'GitLab': 'https://events.gitlab.com/',
  'Google': 'https://developers.google.com/events',
  'Harness': 'https://www.harness.io/events',
  'IBM': 'https://www.ibm.com/events/',
  'Indian Exhibition Services': 'https://ies-india.com/events.php',
  'MathWorks': 'https://www.mathworks.com/company/events.html',
  'Microsoft': 'https://frontiertour.microsoft.com/flow/microsoft/tour/citydirectory/page/citydirectory',
  'MongoDB': 'https://www.mongodb.com/events',
  'Netlify': 'https://www.netlify.com/events/',
  'New Relic': 'https://newrelic.com/events',
  'NVIDIA': 'https://www.nvidia.com/en-in/events/',
  'Oracle': 'https://www.oracle.com/in/events/',
  'OutSystems': 'https://www.outsystems.com/events/',
  'PagerDuty': 'https://www.pagerduty.com/events/',
  'Postman': 'https://www.postman.com/events/',
  'Pulumi': 'https://www.pulumi.com/events/',
  'Razorpay': 'https://razorpay.com/events/',
  'Red Hat': 'https://www.redhat.com/en/events',
  'Rocketlane': 'https://www.rocketlane.com/events',
  'Rubrik': 'https://www.rubrik.com/community/h4r-events',
  'Salesforce': 'https://www.salesforce.com/in/events/',
  'SAP': 'https://www.sap.com/india/events.html',
  'ServiceNow': 'https://www.servicenow.com/events.html',
  'SingleStore': 'https://www.singlestore.com/events/',
  'Snowflake': 'https://www.snowflake.com/events/',
  'Snyk': 'https://snyk.io/events/',
  'Splunk': 'https://www.splunk.com/en_us/about-us/events.html',
  'Sprinklr': 'https://www.sprinklr.com/events/',
  'Supabase': 'https://supabase.com/events',
  'Tailscale': 'https://tailscale.com/events',
  'TechCircle': 'https://research.techcircle.in/events',
  'TechGig': 'https://techgig.com/events',
  'Tradepass': 'https://www.tradepassglobal.com/events-new/',
  'Trescon': 'https://tresconglobal.com/events/',
  'UiPath': 'https://community.uipath.com/bengaluru/',
  'VVDN Technologies': 'https://www.vvdntools.com/events/',
  'Zoho': 'https://www.zoho.com/events/',
  'Zscaler': 'https://www.zscaler.com/events',
};

const employers: { name: string; presence: string; url: string }[] = localEmployers;
const presence = new Map(employers.map(row => [row.name, row]));
export const BENGALURU_COMPANIES: BengaluruCompany[] = COMPANIES.map(company => ({
  name: company.name,
  aliases: company.aliases,
  website: company.website,
  calendar: calendars[company.name],
  presence: presence.get(company.name)?.presence,
  evidence: presence.get(company.name)?.url,
}));

/** Canonical names take precedence over product aliases shared by multiple hosts. */
export function lookupCompany(input: string): BengaluruCompany | undefined {
  const key = companySlug(input);
  if (!key) return;
  const exact = BENGALURU_COMPANIES.find(row => companySlug(row.name) === key);
  if (exact) return exact;
  const matches = BENGALURU_COMPANIES.filter(row => row.aliases?.some(name => companySlug(name) === key));
  return matches.length === 1 ? matches[0] : undefined;
}
