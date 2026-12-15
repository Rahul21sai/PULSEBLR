import { getCurrentUserId } from '@/lib/auth-helpers';
import { canonicalOrigin } from '@/lib/canonical-origin';
import { DISCOVERY_HEADER } from '@/lib/guest-preview/discovery';
import { countDiscoveryMetric } from '@/lib/guest-preview/metrics';
import { errorLogLine } from '@/lib/http/errors';
import connectDB from '@/lib/mongodb';
import { clientKey, rateLimit } from '@/lib/security/rate-limit';

// No body, URL, visitor ID or externally supplied counter value is needed.
export async function POST(request: Request) {
  const site = request.headers.get('sec-fetch-site');
  if (request.headers.get('origin') !== canonicalOrigin() || (site !== null && site !== 'same-origin')) {
    return new Response(null, { status: 403 });
  }
  const activity = request.headers.get(DISCOVERY_HEADER);
  if (activity !== 'directoryViews' && activity !== 'registrationClicks') {
    return new Response(null, { status: 400 });
  }
  const limit = rateLimit(clientKey(request, 'guest-discovery'), { limit: 60, windowMs: 60_000 });
  if (!limit.ok) return new Response(null, { status: 429 });
  try {
    if (!(await getCurrentUserId())) {
      await connectDB();
      await countDiscoveryMetric(activity);
    }
  } catch (error) {
    console.error('Guest activity unavailable:', errorLogLine(error));
  }
  return new Response(null, { status: 204 });
}
