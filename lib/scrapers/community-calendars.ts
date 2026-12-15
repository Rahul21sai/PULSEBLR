// Public chapter directories shared by the ingestion pipeline and source controls.
export interface CommunityCalendar {
  kind: 'bevy' | 'ocg' | 'azure' | 'luma-host';
  label: string;
  url: string;
}

// Verified via each group's public iCalendar on December 14–15, 2026.
// The Meetup adapter checks physical locations even on multi-city feeds.
export const COMMUNITY_MEETUP_GROUPS = [
  'bangalore-ai-tech-talks', 'microsoft-azure-bangalore', 'azure-sql-bangalore-user-group-meetup',
  'data-ai-forum', 'softwarearchitectsbangalore', 'bangalore-dbt-meetup', 'staaake',
  // Vendor ecosystems. A user group is a separate source from the company's
  // own customer conference calendar. Neither implies a paid sponsorship.
  'microsoft-365ug', 'browserstack-meetup-group-bengaluru', 'gittogether-bengaluru',
  'hug-bangalore', 'clickhouse-bangalore-user-group', 'elasticsearch-explorers',
  'bangalore-yugabytedb-user-group', 'tidb-india-user-group', 'bdotnetug',
  // Public groups also have old slugs. Use the current event path from the
  // iCalendar feed so the same edition cannot sidestep the local venue gate.
  'bangalorejug', 'javascriptmeetup', 'jslovers-bengaluru', 'lfdt-bengaluru',
  'platform-resilience-engineering-meetup-group', 'swiftbengaluru',
  'edge-ai-tinyml-bengaluru', 'pytorch-bengaluru', 'blr-embedded-system-forum',
  'bnglr-data-engg', 'bangalore-software-test-automation-group',
];

export const COMMUNITY_CALENDARS: CommunityCalendar[] = [
  { kind: 'bevy', label: 'GDG Bangalore', url: 'https://gdg.community.dev/gdg-bangalore/' },
  { kind: 'bevy', label: 'GDG Cloud Bengaluru', url: 'https://gdg.community.dev/gdg-cloud-bengaluru/' },
  { kind: 'bevy', label: 'GDG on Campus Amity University Bengaluru', url: 'https://gdg.community.dev/gdg-on-campus-amity-university-bengaluru-india/' },
  { kind: 'bevy', label: 'GDG on Campus Dr. Ambedkar Institute of Technology', url: 'https://gdg.community.dev/gdg-on-campus-dr-ambedkar-institute-of-technology-bengaluru-india/' },
  { kind: 'bevy', label: 'Atlassian Community Bangalore', url: 'https://ace.atlassian.com/bangalore/' },
  { kind: 'bevy', label: 'Salesforce Developer Group Bengaluru', url: 'https://trailblazercommunitygroups.com/salesforce-developer-group-bengaluru-india/' },
  { kind: 'bevy', label: 'Salesforce Admin Group Bengaluru', url: 'https://trailblazercommunitygroups.com/salesforce-admin-group-bengaluru-india/' },
  { kind: 'bevy', label: 'Salesforce Marketer Group Bengaluru', url: 'https://trailblazercommunitygroups.com/salesforce-marketer-group-bengaluru-india/' },
  { kind: 'bevy', label: 'Salesforce Women in Tech Bengaluru', url: 'https://trailblazercommunitygroups.com/salesforce-women-in-tech-group-bengaluru-india/' },
  { kind: 'bevy', label: 'MuleSoft Bangalore', url: 'https://meetups.mulesoft.com/bangalore/' },
  { kind: 'bevy', label: 'Bengaluru Splunk User Group', url: 'https://usergroups.splunk.com/bengaluru-splunk-user-group/' },
  { kind: 'bevy', label: 'Snowflake Bengaluru', url: 'https://usergroups.snowflake.com/bengaluru/' },
  { kind: 'bevy', label: 'UiPath Bengaluru', url: 'https://community.uipath.com/bengaluru/' },
  { kind: 'ocg', label: 'Cloud Native Bangalore', url: 'https://ocgroups.dev/cncf/group/cloud-native-bangalore' },
  { kind: 'ocg', label: 'Resiliency & Platform Engineering Bengaluru', url: 'https://ocgroups.dev/cncf/group/fr753cc' },
  { kind: 'ocg', label: 'Valkey Bengaluru', url: 'https://ocgroups.dev/valkey/group/valkey-india-blr' },
  { kind: 'ocg', label: 'CDF Bangalore Chapter', url: 'https://ocgroups.dev/cd-foundation/group/bangalore' },
  { kind: 'azure', label: 'Azure Developer Community', url: 'https://azdevcommunity.com/events' },
  { kind: 'luma-host', label: 'Paytm Community', url: 'https://luma.com/user/paytm' },
];
