'use client';

import { useEffect, useState } from 'react';
import { Banner } from '../components/ui';
import styles from './admin-dashboard.module.css';
import { BarList, NoRows, Panel, Sparkline, StatCard, StatSkeletons, num } from './AdminUI';
import type { PreviewEngagement } from '@/lib/guest-preview/metrics';
import { relativeTime, shortDateIST } from '@/lib/format';

/**
 * Users & engagement — "did anyone use this yesterday".
 *
 * ── WHY THIS PANEL MATTERS MORE THAN IT LOOKS ───────────────────────────────────────────────
 *
 * Before it, `/admin` reported two integers about people: `users.total` and `trackerEntries`. Neither
 * has time in it, so nothing about the product could be measured — not whether a feed change helped,
 * not whether anybody came back, not whether the scan flow is used at all. Two integers cannot
 * falsify a claim, which means every product decision was being made on impressions. This is the
 * instrument that makes the other panels' decisions checkable, which is why it was built before them.
 *
 * ── IT SAYS WHAT "ACTIVE" MEANS, ON SCREEN ──────────────────────────────────────────────────
 *
 * Aggregate guest directory views are separate from account activity. "Active"
 * counts a WRITE — saving an event, scanning a person, making a folder, adding an event by hand — so
 * it is a higher bar than a visit. The route sends that definition as `activeMeans` and it is printed
 * rather than left to the reader to assume, because a retention number whose definition is unstated
 * is a number that will eventually be quoted wrongly.
 *
 * ── THE PER-USER TABLE IS THE POINT AT THIS SCALE ───────────────────────────────────────────
 *
 * With single-digit accounts, a retention curve is noise and a table is signal: you can see which
 * account did what and when. It is capped so it stays a table if that ever changes.
 */

interface Engagement {
  window: { days: number };
  preview: PreviewEngagement;
  activeMeans: string;
  users: {
    total: number;
    newThisWeek: number;
    signupSeries: Array<{ day: string; count: number }>;
    weeklyActive: number;
    monthlyActive: number;
    neverActive: number;
    d1: { cohort: number; returned: number; rate: number | null };
  };
  eventsSaved: {
    total: number;
    thisWeek: number;
    series: Array<{ day: string; count: number }>;
    byStatus: Array<{ status: string; count: number }>;
  };
  contacts: {
    total: number;
    thisWeek: number;
    series: Array<{ day: string; count: number }>;
    folders: number;
  };
  userAdded: { events: number };
  perUser: Array<{
    email: string;
    name: string;
    signedUpAt: string;
    lastActiveAt: string | null;
    tracked: number;
    contacts: number;
    folders: number;
    added: number;
  }>;
}

export default function EngagementPanel() {
  const [data, setData] = useState<Engagement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/engagement');
        if (!active) return;
        if (!res.ok) {
          setError(`Could not load engagement stats (HTTP ${res.status}).`);
          setLoading(false);
          return;
        }
        const json = (await res.json()) as Engagement;
        if (!active) return;
        setData(json);
        setLoading(false);
      } catch {
        if (active) {
          setError('Could not reach the server.');
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (loading && !data) return <StatSkeletons count={4} />;
  // A failed fetch must never render as zeros. "0 users this week" is a confident factual claim, and
  // standing it in for a broken request is the calendar's "No events this month" mistake.
  if (error) return <Banner tone="error">{error}</Banner>;
  if (!data) return <Banner tone="error">No engagement data came back.</Banner>;

  const { users, eventsSaved, contacts } = data;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Signed-up users" value={num(users.total)} sub={`${users.newThisWeek} in the last 7 days`} />
        <StatCard
          label="Weekly active"
          value={num(users.weeklyActive)}
          sub={`${num(users.monthlyActive)} in 28 days`}
          tone="accent"
        />
        <StatCard
          label="Came back after day 1"
          value={users.d1.rate === null ? '—' : `${users.d1.rate}%`}
          sub={`${users.d1.returned} of ${users.d1.cohort} who had the chance`}
        />
        <StatCard
          label="No activity yet"
          value={num(users.neverActive)}
          sub="No recorded actions"
          tone={users.neverActive > 0 ? 'warn' : undefined}
        />
      </div>

      <Banner tone="info">
        <strong>Active</strong> means {data.activeMeans}
      </Banner>

      <AccountDirectory accounts={data.perUser} total={users.total} />

      <Panel title="Public discovery" subtitle={`Last ${data.window.days} calendar days in Bengaluru. Views and clicks include repeats. No visitor IDs connect them to accounts.`}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Preview loads" value={num(data.preview.loads)} sub="Successful homepage preview requests" />
          <StatCard label="Directory views" value={num(data.preview.directoryViews)} sub="Guests opening the events directory" />
          <StatCard label="Register clicks" value={num(data.preview.registrationClicks)} sub="Guest clicks on Register. Ticketing sites handle completion." />
          <StatCard label="New accounts" value={num(data.preview.newAccounts)} sub="All signup paths" />
          <StatCard label="Preview signups" value={num(data.preview.signups)} sub="New accounts from preview sign-in or Save" />
          <StatCard label="With a saved event" value={num(data.preview.saved)} sub="Preview signups who still have a saved event" />
          <StatCard
            label="Saved on days 1–7"
            value={data.preview.eligible ? `${num(data.preview.returned)} / ${num(data.preview.eligible)}` : '—'}
            sub={data.preview.eligible
              ? 'Preview signups with a retained save in the following week'
              : 'Available after a signup has had seven full calendar days'}
          />
          <StatCard label="Cards live now" value={num(data.preview.published)}
            sub={`${num(data.preview.newWithCard)} of ${num(data.preview.newAccounts)} new accounts currently publish a card`} />
        </div>
      </Panel>

      <div className="grid lg:grid-cols-2 gap-5">
        <Panel title="Signups" subtitle={`Daily, last ${data.window.days} days, IST`}>
          <Sparkline series={users.signupSeries} label="signups per day" />
        </Panel>

        <Panel
          title="Events saved"
          subtitle={`${num(eventsSaved.total)} all time · ${eventsSaved.thisWeek} this week`}
        >
          <Sparkline series={eventsSaved.series} label="events saved per day" />
        </Panel>
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <Panel
          title="People captured"
          subtitle={`${num(contacts.total)} contacts in ${num(contacts.folders)} folders · ${contacts.thisWeek} this week`}
        >
          <Sparkline series={contacts.series} label="contacts captured per day" />
        </Panel>

        <Panel title="Where saved events sit" subtitle="Tracker board, by column">
          {eventsSaved.byStatus.length === 0 ? (
            <NoRows>Nobody has saved an event yet.</NoRows>
          ) : (
            <BarList items={eventsSaved.byStatus.map(s => ({ name: s.status, count: s.count }))} />
          )}
        </Panel>
      </div>

      {data.userAdded.events > 0 && (
        <Banner tone="info">
          <strong>{data.userAdded.events}</strong> event
          {data.userAdded.events === 1 ? ' was' : 's were'} added by hand by a user. Those are supply
          the scraper never had — check Submissions for any waiting on a decision.
        </Banner>
      )}
    </div>
  );
}

function AccountDirectory({ accounts, total }: { accounts: Engagement['perUser']; total: number }) {
  // Keep account details out of URLs, browser history and further network requests.
  const [query, setQuery] = useState('');
  const [segment, setSegment] = useState('all');
  const [order, setOrder] = useState('active');
  const term = query.trim().toLowerCase();
  const visible = accounts.filter(account => {
    if (segment === 'inactive' && account.lastActiveAt) return false;
    if (segment === 'tracked' && !account.tracked) return false;
    if (segment === 'contacts' && !account.contacts) return false;
    if (segment === 'added' && !account.added) return false;
    return !term || [account.name, account.email].some(value => value?.toLowerCase().includes(term));
  });
  if (order === 'signup') visible.sort((a, b) => Date.parse(b.signedUpAt) - Date.parse(a.signedUpAt));
  if (order === 'tracked') visible.sort((a, b) => b.tracked - a.tracked);
  if (order === 'contacts') visible.sort((a, b) => b.contacts - a.contacts);

  return <Panel title="Account directory"
    subtitle={accounts.length < total ? `Search covers the ${num(accounts.length)} newest of ${num(total)} accounts.` : undefined}
    action={<span className="ty-meta" role="status">{num(visible.length)} of {num(accounts.length)} shown</span>}>
    <div className={styles.directoryFilters}>
      <input type="search" aria-label="Search accounts by name or email" placeholder="Search by name or email" value={query}
        onChange={event => setQuery(event.target.value)} />
      <select aria-label="Account activity" value={segment} onChange={event => setSegment(event.target.value)}>
        <option value="all">All accounts</option>
        <option value="inactive">No activity yet</option>
        <option value="tracked">Tracked events</option>
        <option value="contacts">Added people</option>
        <option value="added">Added events</option>
      </select>
      <select aria-label="Sort accounts" value={order} onChange={event => setOrder(event.target.value)}>
        <option value="active">Last active</option>
        <option value="signup">Newest accounts</option>
        <option value="tracked">Most tracked</option>
        <option value="contacts">Most people</option>
      </select>
    </div>
    {visible.length === 0 ? <NoRows>{accounts.length ? 'No matches. Try another name or activity filter.' : 'No accounts yet.'}</NoRows> :
      <div className={styles.accounts}>
        <table aria-label="Account activity">
          <thead>
            <tr>
              {['Account', 'Signed up', 'Last active', 'Tracked', 'People', 'Folders', 'Added'].map(label =>
                <th key={label} scope="col">{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {visible.map(account => <tr key={account.email}>
              <th scope="row">{account.name}<small>{account.email}</small></th>
              <td><span>Signed up</span>{shortDateIST(account.signedUpAt)}</td>
              <td><span>Last active</span>{account.lastActiveAt ? relativeTime(account.lastActiveAt) : 'Never'}</td>
              <td><span>Tracked</span>{num(account.tracked)}</td>
              <td><span>People</span>{num(account.contacts)}</td>
              <td><span>Folders</span>{num(account.folders)}</td>
              <td><span>Added</span>{num(account.added)}</td>
            </tr>)}
          </tbody>
        </table>
      </div>}
  </Panel>;
}
