import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import connectDB from '@/lib/mongodb';
import Event from '@/lib/models/Event';
import { COMPANIES, companySlug } from '@/lib/companies/registry';
import { BENGALURU_COMPANIES } from '@/lib/companies/bengaluru';
// Every `$match` below comes from here. It carries the PUBLIC, NOT-DELETED scope for every
// caller: this route used to match on date alone and published private events' organiser names
// in the unmatched-hosts list. The builders live outside this file because Next type-checks a
// route module's exports against an allow-list, so a helper exported from here breaks the build.
import { attributedEventsMatch, unmatchedHostsMatch } from '@/lib/companies/directory-scope';
import { errorLogLine, routeFailure } from '@/lib/http/errors';

const profiles = new Map(BENGALURU_COMPANIES.map(company => [company.name, company]));

/**
 * GET /api/companies — every company with events, plus their counts.
 *
 * Params:
 *   includeEmpty=true   also return registry companies with no current events
 *   sector=<name>       filter to one sector
 *   techOnly=true       use Discover's public event scope
 *
 * The counts come from the `companies` array on each event, which is resolved at
 * ingest from the host/title (see lib/companies/resolve.ts). Attribution lives on
 * the event rather than being computed here so the browse page is one indexed
 * aggregation rather than ~100 regex queries.
 */
export async function GET(request: NextRequest) {
  const gate = await requireUser();
  if ('response' in gate) return gate.response;
  try {
    await connectDB();
    const now = new Date();
    const params = request.nextUrl.searchParams;
    const includeEmpty = params.get('includeEmpty') === 'true';
    const techOnly = params.get('techOnly') === 'true';
    const sector = params.get('sector');

    const rows = await Event.aggregate([
      { $match: attributedEventsMatch(now, techOnly) },
      { $unwind: '$companies' },
      {
        $group: {
          _id: '$companies',
          upcoming: { $sum: 1 },
          flagships: { $sum: { $cond: [{ $eq: ['$tier', 'flagship'] }, 1, 0] } },
          techEvents: { $sum: { $cond: ['$isTechEvent', 1, 0] } },
          nextEventAt: { $min: '$startDateTime' },
          // A representative image so the browse page isn't a wall of monograms.
          image: { $first: '$imageUrl' },
        },
      },
      { $sort: { upcoming: -1 } },
    ]);

    const counts = new Map(rows.map(r => [r._id as string, r]));

    const companies = COMPANIES
      .filter(company => !sector || company.sector === sector)
      .map(company => {
        const row = counts.get(company.name);
        const profile = profiles.get(company.name);
        return {
          name: company.name,
          slug: companySlug(company.name),
          sector: company.sector,
          website: company.website,
          aliases: company.aliases,
          calendar: profile?.calendar,
          presence: profile?.presence,
          evidence: profile?.evidence,
          upcoming: row?.upcoming ?? 0,
          flagships: row?.flagships ?? 0,
          techEvents: row?.techEvents ?? 0,
          nextEventAt: row?.nextEventAt ?? null,
          imageUrl: row?.image ?? null,
        };
      })
      .filter(company => includeEmpty || company.upcoming > 0)
      .sort((a, b) => b.upcoming - a.upcoming || a.name.localeCompare(b.name));

    // Hosts that carry events but aren't in the registry yet — the honest signal of
    // what the registry is still missing, surfaced rather than hidden.
    //
    // The unattributed test must cover BOTH shapes. `{ companies: [] }` only matches
    // an explicitly-empty array, so events written before the field existed (where
    // it is absent entirely) were silently excluded and this list came back empty.
    //
    // THIS is the stage that leaked: a private or pending hand-added event always has an empty
    // `companies`, so without the public scope its organiser name appeared here, publicly.
    const unmatchedHosts = await Event.aggregate([
      { $match: unmatchedHostsMatch(now, techOnly) },
      { $group: { _id: '$organizer', n: { $sum: 1 } } },
      { $sort: { n: -1 } },
      { $limit: 20 },
    ]);

    return NextResponse.json({
      companies,
      totals: {
        withEvents: companies.filter(c => c.upcoming > 0).length,
        inRegistry: COMPANIES.length,
        attributedEvents: rows.reduce((sum, r) => sum + r.upcoming, 0),
      },
      unmatchedHosts: unmatchedHosts.map(h => ({ name: h._id, events: h.n })),
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('Error fetching companies:', errorLogLine(error));
    const failure = routeFailure(error, 'Failed to fetch companies');
    return NextResponse.json(failure.body, { status: failure.status });
  }
}
