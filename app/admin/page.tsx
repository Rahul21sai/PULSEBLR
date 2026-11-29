import { redirect } from 'next/navigation';
import { auth } from '@/auth';
import { isAdminEmail } from '@/lib/admin';
import { loginHref } from '@/lib/auth-callback-url';
import AdminDashboard from './AdminDashboard';

/**
 * /admin — the operator's side of PulseBLR.
 *
 * This is a SERVER component on purpose. proxy.ts can only check that a session cookie
 * exists — it cannot know whether that session belongs to an admin, because the
 * allowlist lives on the server and the proxy runs before any DB/session decode we
 * control. So the real check happens here, before any admin markup is generated, and a
 * non-admin never receives the HTML at all.
 *
 * Every action the dashboard offers is ALSO gated by requireAdmin() in its API route.
 * This page is the "don't show it" layer; the route is the boundary.
 */
export const metadata = {
  title: 'Admin dashboard · PulseBLR',
  description: 'Review event submissions, manage the public feed and monitor scheduled jobs.',
};

export default async function AdminPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();

  // Not signed in at all → the normal login flow, returning here afterwards.
  if (!session?.user?.email) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(await searchParams)) {
      if (typeof value === 'string') query.append(key, value);
      else if (Array.isArray(value)) value.forEach(item => query.append(key, item));
    }
    redirect(loginHref(query.size ? `/admin?${query}` : '/admin'));
  }

  // Signed in but not an admin → send them to the product, not to a 403 page. A regular
  // user has no reason to know this route exists.
  if (!isAdminEmail(session.user.email)) redirect('/');

  return <AdminDashboard />;
}
