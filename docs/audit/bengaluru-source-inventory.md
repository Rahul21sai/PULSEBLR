# Bengaluru event sources · 15 December 2026

The [company coverage CSV](company-source-coverage.csv) covers all 759 registered names across companies, trade bodies and community groups. The 14-day query planner includes every name. A planned search can still fail or yield nothing. No public directory establishes a complete count of every tech company or organizer in Bengaluru.

## What the evidence supports

| Check | Result |
| --- | --- |
| City references supplied | 508 names. The registry labels 82 as headquarters, 41 as offices and 385 as directory listings. |
| Same entry | 158 names match the company field of an entry whose own location includes Bengaluru or Bangalore. They come from [Inc42](https://inc42.com/features/indian-unicorn-tracker-funding-investors-revenue-and-more/) (111), [Y Combinator](https://www.ycombinator.com/companies/location/india) (29) and [GCC Explorer](https://gccexplorer.com/technology-gcc-companies-in-bangalore) (18). A company can list several cities. |
| Bengaluru directory | Another 252 names match company entries on pages with the city in both the URL and heading. They come from [Flexiple](https://flexiple.com/gcc/bengaluru) (146), [GCC Scout](https://www.gccscout.com/gccs/india/bengaluru) (50), [Inc42](https://inc42.com/lists/top-30-funded-ai-startups-in-bengaluru-2026/) (36) and [Built In](https://builtin.com/articles/it-companies-in-bangalore) (20). |
| No directory match | 349 names remain unmatched by either method. These include 55 with a weaker page-level signal, 66 with other inconclusive references and 228 without an existing reference. An unmatched company may still operate locally. |
| Original references | Of 508 supplied URLs counted by company, 323 contain a normalized name or alias and the city somewhere on the page, 117 lack a name match, 15 matched without a city, 31 need PDF review, 15 pages were incomplete and 7 returned HTTP 403. These counts overlap the directory checks. |
| Watchlist | Of 251 records without an original employer reference, 23 have a directory match, including Accenture, Cloudera and MathWorks. They remain on the watchlist pending individual confirmation. |
| First-party calendar check | 65 configured pages, 54 readable HTML responses. Four checks were deferred following refusals on the same host. Two were unavailable, two returned 403, one 429, one 202, and one was incomplete. |
| Direct community check | 19 chapter pages and 27 Meetup groups. All 46 returned without adapter errors. There were 25 raw iCalendar entries, seven candidate events and three links needing review across MuleSoft, Azure and Paytm. |

The CSV’s **Directory match** and **Directory source** columns cross-check every canonical company name against the selected public directories. They require an exact normalized company label and prefer a location in the same entry. They exclude product aliases. The 410 matches are leads for verifying local presence. They do not confirm a current office, headquarters or open event. The separate **Evidence page** column checks the original reference and permits aliases. A page can mention the company and the city in unrelated rows.

The CSV checks the flagship calendar field. The universal adapter, individual microsites, venue watchlist and chapter feeds run separately. A readable HTML document is weak availability evidence. It says nothing about how many events are current, local or open for registration. Run totals here precede database matching. This audit made no database changes.

## Upcoming editions to compare with the feed

| Date in IST | Publisher or organizer | Finding |
| --- | --- | --- |
| 19 Dec 2026 | [BrowserStack Bengaluru](https://www.meetup.com/browserstack-meetup-group-bengaluru/events/317791798/) | QA Meetup, Beyond Shift-Left. Passed the local chapter checks. |
| 19 Dec 2026 | [Platform and Resilience Engineering](https://www.meetup.com/platform-resilience-engineering-meetup-group/events/317302507/) | Platform Engineering & AI Infrastructures. Passed the local chapter checks. |
| 26 Dec 2026 | [JSLovers Bengaluru](https://www.meetup.com/jslovers-bengaluru/events/317809375/) | The Builders' Day Out. Check the technical programme before promoting. |
| 22–23 Jan 2027 | [Hasgeek, The Fifth Elephant](https://hasgeek.com/fifthelephant/winter-2027/) | TERI, Domlur. The public page has an older year in the title. Use the edition's stated dates. |
| 23 Jan 2027 | [JavaScript Meetup](https://www.meetup.com/javascriptmeetup/events/317773395/) | Zero to Rust. Passed the local chapter checks. |
| 25–27 Feb 2027 | [Atlassian corporate events](https://www.atlassian.com/company/events) | Team for Builders. Keep separate from [Atlassian Community Events Bangalore](https://ace.atlassian.com/bangalore/). |
| 2–5 Mar 2027 | [PGConf India](https://pgconf.in/events) | Sheraton Grand Hotel at Brigade Gateway. Check the edition page for session and ticket details. |
| 16–17 Mar 2027 | [AIM, MLDS](https://mlds.analyticsindiamag.com/ai-conference-bangalore-2027) | Check the Bengaluru edition. The same [publisher calendar](https://aim.media/discover-events) also lists Hyderabad. The two pages disagree on start time. |
| 13–14 May 2027 | [AIM, Data Engineering Summit](https://des.analyticsindiamag.com/) | The edition parser accepted the NIMHANS Convention Centre listing. The reviewed event manifest may already cover it. |
| 15–17 Sep 2027 | [AIM, Cypher](https://aim.media/discover-events/cypher-2027) | The publisher gives the city without a venue. Held for review. |
| Sep 2027 | [Inc42 CTO Summit](https://events.inc42.com/cto-summit/) | Leadership audience. Verify admission restrictions and venue before adding to public discovery. |
| 17–19 Nov 2027 | [Bengaluru Tech Summit](https://www.bengalurutechsummit.com/index.php/about-event/about.php) | The event site announces a return to BIEC. Its page title still refers to 2026. Review the fresh edition when published. |

## Organizers and calendars

The direct calendar column in the CSV is the production source of truth for the flagship adapter. Calendar links can propose an edition. The edition must independently establish a future date, a physical local venue, public admission and technical relevance. The same publisher may run community, customer and partner events.

| Producer or network | Public source and treatment |
| --- | --- |
| AIM Media House | [AIM calendar](https://aim.media/discover-events) and [ADaSci](https://adasci.org/events) are direct sources. ADaSci also lists exams and online cohorts. Accept only qualifying editions. |
| Younion Brand Experiences | [Portfolio](https://www.younion.live/our-work) and [agency site](https://www.younion.live/). Search by producer name and client. AWS and Snowflake case studies describe earlier work. No recurring public upcoming calendar was established. |
| EFY Group | [Electronics Expo](https://www.efyexpo.com/) is direct. Check [Open Source India](https://www.opensourceindia.in/faq/) separately. Its published October 2026 dates have passed. |
| Trescon | [Global events](https://tresconglobal.com/events/) is direct. Past-event reports are unsuitable for import. |
| Tradepass | [Events](https://www.tradepassglobal.com/events-new/) is direct. Verify city and admission for each leadership summit. |
| DSCI | [Data Security Council of India events](https://www.dsci.in/events/) is direct. Check Bengaluru venue and registration for cybersecurity conferences. |
| CIO&Leader | [Upcoming events](https://www.cioandleader.com/upcoming-events/) is direct. Closed leadership meetings are excluded. |
| TechCircle | [Research events](https://research.techcircle.in/events) is direct. Unapproved partner domains go to review. |
| TechGig | [Tech events](https://techgig.com/events) is direct. Exclude online competitions from physical city matches. |
| Fractal | [Event hub](https://fractal.ai/resource-hub/events/) is direct. Check technical workshops against the specific event page. |
| Exito Media Concepts | [Organizer site](https://www.exito-e.com/) and [APAC calendar](https://www.exito-e.com/what-exito-events-are-happening-across-apac-in-2026-27/). Search target. |
| Gartner | [Conferences](https://www.gartner.com/en/conferences/calendar). Search target. The calendar returned 403 during the probe. |
| Clavent | [Event archive](https://clavent.com/explore-events/). Search target. Bengaluru links in the probe dated to 2018 and 2019. |
| STeP-IN Forum | [Summit](https://stepinsummit.stepinforum.org/) announced a waitlist. [Calendar](https://stepinforum.org/upcoming-events/) returned 502. Search target. |
| Zinnov | [Confluence India](https://confluence.zinnov.com/india) and [upcoming events](https://zinnov.com/event/upcoming-events/). Search target. The calendar probe found no structured Bengaluru links. |
| YourStory | [TechSparks](https://events.yourstory.com/techsparks-2026). Search target. The page is for the previous edition. |
| Hasgeek | [The Fifth Elephant](https://hasgeek.com/fifthelephant/winter-2027/) and [Rootconf](https://hasgeek.com/rootconf/calendar) have dedicated platform coverage. |
| FOSS United | [Bengaluru chapter](https://platform.fossunited.org/c/bengaluru). Existing FOSS United adapter covers the platform. |
| AWS User Group | [Bengaluru chapter](https://www.meetup.com/awsugblr/) is a full-run Meetup seed. [Community Day](https://acd.awsugblr.in/) is separate from the [AWS summits calendar](https://aws.amazon.com/events/summits/). |
| Nasscom | Check the [national calendar](https://www.nasscom.in/events) by edition. The first upcoming event in the probe was in Mumbai. |
| apidays | [Events](https://apidays.global/events) lists India in August 2027. A country listing cannot establish the Bengaluru venue. |
| Agile India | The [organizer announcement](https://2025.agileindia.org/one-last-time-2025-will-be-the-final-agile-india/) identifies 2025 as the final edition. Do not infer annual recurrence. |

## Focused community inventory

These sources are included in both the community-only scan and the full pipeline, subject to source controls. Other citywide Meetup seeds also run in the full pipeline. An accepted count of zero can mean no upcoming listings or no eligible local edition. Group membership and branding do not establish corporate sponsorship.

The initial screening checked 85 Meetup calendar URLs. Twenty additional groups entered the focused set. Several old names pointed to the same event IDs. For example, two Microsoft slugs led to the same Microsoft 365 event, and the Python group was already covered through BangPypers.

| Chapter | Adapter | Candidate events | To review |
| --- | --- | ---: | ---: |
| [AICamp Bangalore AI Tech Talks](https://www.meetup.com/bangalore-ai-tech-talks/) | Meetup | 1 | 0 |
| [Atlassian Community Events](https://ace.atlassian.com/bangalore/) | Bevy | 0 | 0 |
| [Azure Developer Community](https://azdevcommunity.com/events) | Azure | 0 | 1 |
| [Azure SQL Bangalore User Group](https://www.meetup.com/azure-sql-bangalore-user-group-meetup/) | Meetup | 1 | 0 |
| [BLR Embedded System Forum](https://www.meetup.com/blr-embedded-system-forum/) | Meetup | 0 | 0 |
| [Bangalore .NET User Group](https://www.meetup.com/bdotnetug/) | Meetup | 0 | 0 |
| [Bangalore Java User Group](https://www.meetup.com/bangalorejug/) | Meetup | 0 | 0 |
| [Bangalore Test Automation Group](https://www.meetup.com/bangalore-software-test-automation-group/) | Meetup | 0 | 0 |
| [Bangalore dbt Meetup](https://www.meetup.com/bangalore-dbt-meetup/) | Meetup | 0 | 0 |
| [Bengaluru Data Engineering Group](https://www.meetup.com/bnglr-data-engg/) | Meetup | 0 | 0 |
| [BrowserStack Bengaluru](https://www.meetup.com/browserstack-meetup-group-bengaluru/) | Meetup | 1 | 0 |
| [ClickHouse Bangalore](https://www.meetup.com/clickhouse-bangalore-user-group/) | Meetup | 0 | 0 |
| [Cloud Native Bangalore](https://ocgroups.dev/cncf/group/cloud-native-bangalore) | Open Community Groups | 0 | 0 |
| [Continuous Delivery Foundation Bangalore](https://ocgroups.dev/cd-foundation/group/bangalore) | Open Community Groups | 0 | 0 |
| [Data + AI Forum](https://www.meetup.com/data-ai-forum/) | Meetup | 1 | 0 |
| [Edge AI and TinyML](https://www.meetup.com/edge-ai-tinyml-bengaluru/) | Meetup | 0 | 0 |
| [Elastic Bangalore](https://www.meetup.com/elasticsearch-explorers/) | Meetup | 0 | 0 |
| [GDG Amity University Bengaluru](https://gdg.community.dev/gdg-on-campus-amity-university-bengaluru-india/) | Bevy | 0 | 0 |
| [GDG Cloud Bengaluru](https://gdg.community.dev/gdg-cloud-bengaluru/) | Bevy | 0 | 0 |
| [GDG Dr. Ambedkar Institute of Technology](https://gdg.community.dev/gdg-on-campus-dr-ambedkar-institute-of-technology-bengaluru-india/) | Bevy | 0 | 0 |
| [GitTogether Bengaluru](https://www.meetup.com/gittogether-bengaluru/) | Meetup | 0 | 0 |
| [Google Developer Groups Bangalore](https://gdg.community.dev/gdg-bangalore/) | Bevy | 0 | 0 |
| [HashiCorp Bangalore](https://www.meetup.com/hug-bangalore/) | Meetup | 0 | 0 |
| [JSLovers Bengaluru](https://www.meetup.com/jslovers-bengaluru/) | Meetup | 1 | 0 |
| [JavaScript Meetup](https://www.meetup.com/javascriptmeetup/) | Meetup | 1 | 0 |
| [LF Decentralized Trust Bengaluru](https://www.meetup.com/lfdt-bengaluru/) | Meetup | 0 | 0 |
| [Microsoft 365, Power Platform and Cloud Security](https://www.meetup.com/microsoft-365ug/) | Meetup | 0 | 0 |
| [Microsoft Azure Bangalore](https://www.meetup.com/microsoft-azure-bangalore/) | Meetup | 0 | 0 |
| [MuleSoft Bangalore](https://meetups.mulesoft.com/bangalore/) | Bevy | 0 | 1 |
| [Paytm Community](https://luma.com/user/paytm) | Luma host | 0 | 1 |
| [Platform and Resilience Engineering](https://www.meetup.com/platform-resilience-engineering-meetup-group/) | Meetup | 1 | 0 |
| [PyTorch Bengaluru](https://www.meetup.com/pytorch-bengaluru/) | Meetup | 0 | 0 |
| [Resiliency and Platform Engineering Bengaluru](https://ocgroups.dev/cncf/group/fr753cc) | Open Community Groups | 0 | 0 |
| [Salesforce Admin Group](https://trailblazercommunitygroups.com/salesforce-admin-group-bengaluru-india/) | Bevy | 0 | 0 |
| [Salesforce Developer Group](https://trailblazercommunitygroups.com/salesforce-developer-group-bengaluru-india/) | Bevy | 0 | 0 |
| [Salesforce Marketer Group](https://trailblazercommunitygroups.com/salesforce-marketer-group-bengaluru-india/) | Bevy | 0 | 0 |
| [Salesforce Women in Tech](https://trailblazercommunitygroups.com/salesforce-women-in-tech-group-bengaluru-india/) | Bevy | 0 | 0 |
| [Snowflake Bengaluru](https://usergroups.snowflake.com/bengaluru/) | Bevy | 0 | 0 |
| [Software Architects Bangalore](https://www.meetup.com/softwarearchitectsbangalore/) | Meetup | 0 | 0 |
| [Splunk User Group](https://usergroups.splunk.com/bengaluru-splunk-user-group/) | Bevy | 0 | 0 |
| [Swift Bengaluru](https://www.meetup.com/swiftbengaluru/) | Meetup | 0 | 0 |
| [TiDB India](https://www.meetup.com/tidb-india-user-group/) | Meetup | 0 | 0 |
| [UiPath Bengaluru](https://community.uipath.com/bengaluru/) | Bevy | 0 | 0 |
| [Valkey Bengaluru](https://ocgroups.dev/valkey/group/valkey-india-blr) | Open Community Groups | 0 | 0 |
| [YugabyteDB Bangalore](https://www.meetup.com/bangalore-yugabytedb-user-group/) | Meetup | 0 | 0 |
| [staaake](https://www.meetup.com/staaake/) | Meetup | 0 | 0 |

## Repeat the checks

- `npx tsx scripts/diag-company-coverage.ts` prints every registered company, local evidence reference and planned discovery coverage as CSV. Add `--check-links` for a public read-only page check. It requests each distinct reference once, defers later URLs on the same host after 403 or 429 and leaves PDF evidence for review.
- `npx tsx scripts/diag-seed-integrity.ts` checks duplicate slugs, aliases and seed handles.
- `npm run scrape -- --dry-run --only=communities` runs the community adapters without ingestion. The table above was measured by calling the individual production adapters directly. Full pipeline deduplication and cross-source checks can reduce the candidate count.
- `npm run scrape -- --dry-run --company="AIM Media House"` checks one organizer. Public search depends on provider availability. Never interpret a failed calendar as proof that the company has no events.
