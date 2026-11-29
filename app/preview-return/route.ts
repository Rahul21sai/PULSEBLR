import { previewDestination } from '@/lib/preview-return';

export function GET(request: Request) {
  const url = new URL(request.url);
  const target = new URL(previewDestination(url.searchParams.get('returnTo')), url.origin);
  const location = target.href.slice(url.origin.length);
  return new Response(null, {
    status: 303,
    headers: { Location: location, 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' },
  });
}
