'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { FeedEvent } from '@/lib/event-types';
import { failureLead, fetchJson, toRemote, type Remote } from '@/lib/fetch-result';
import InstallPrompt from './InstallPrompt';
import { GUEST_PREVIEW_LIMIT } from '@/lib/guest-preview/limits';
import Logo from './Logo';
import ThemeToggle from './ThemeToggle';
import QrCode from './QrCode';
import BengaluruPassArt from './BengaluruPassArt';
import CardTilt from './cards/CardTilt';
import DirectoryGoogleButton from './DirectoryGoogleButton';
import EventGridCard from './EventGridCard';
import { Skeleton } from './ui';
import styles from './GuestEventPreview.module.css';

type Preview = { events: FeedEvent[]; total: number };

function Arrow({ down = false }: { down?: boolean }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={down ? 'M12 3v17m-7-7 7 7 7-7' : 'M4 12h16m-7-7 7 7-7 7'} />
    </svg>
  );
}

function CardDemo({ demoVCard }: { demoVCard: string }) {
  const [flipped, setFlipped] = useState(false);
  return (
    <div id="demo" className={styles.demo} data-flipped={flipped} role="group" aria-label="Sample contact card">
      <div className={styles.artwork}>
        <div className={styles.ticket} aria-hidden="true">
          <BengaluruPassArt jade="#175840" print="#b8f5d1" />
          <span>Bengaluru</span><b>BLR</b>
        </div>
        <div className={styles.cardPosition}>
          <div className={styles.flip}>
            <div className={styles.front} aria-hidden={flipped}>
              <CardTilt className={styles.stock}>
                <svg aria-hidden="true" className={styles.weave} viewBox="0 0 400 240" fill="none">
                  {Array.from({ length: 30 }, (_, i) => (
                    <path key={i} d={`M${95 + i * 7} 260 Q${405 - i * 4} ${215 - i * 6} 430 ${14 + i * 6}`} />
                  ))}
                </svg>
                <div className={styles.cardHeader}><Logo />PulseBLR<span>Sample card</span></div>
                <div className={styles.identity}>
                  <strong>Maya Rao</strong>
                  <span>Product engineer · Bengaluru</span>
                </div>
                {/* Pointer shortcut. The persistent flip button below serves keyboard and assistive tech. */}
                <button type="button" className={styles.cardTap} tabIndex={-1}
                  disabled={flipped} onClick={() => setFlipped(true)} aria-label="Flip sample card" />
              </CardTilt>
            </div>
            <div className={styles.back} aria-hidden={!flipped}>
              {flipped && <QrCode value={demoVCard} size={204} ariaLabel="QR for Maya Rao’s fictional contact" />}
              <p><strong>Sample QR</strong>Scan to preview. No details are sent.</p>
            </div>
          </div>
        </div>
      </div>
      <button className={styles.flipControl} onClick={() => setFlipped(!flipped)} type="button">
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8"
          fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 10a8 8 0 0 1 14-4l2 3m0-5v5h-5M20 14a8 8 0 0 1-14 4l-2-3m0 5v-5h5" />
        </svg>
        {flipped ? 'Show sample card' : 'Flip for a sample QR'}
      </button>
    </div>
  );
}

export default function GuestEventPreview({ supportEmail, demoVCard }: {
  supportEmail: string; demoVCard: string;
}) {
  const [preview, setPreview] = useState<Remote<Preview>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const result = await fetchJson<Preview>('/api/events/preview', { signal: controller.signal });
      const next = toRemote(result, data => {
        if (!Array.isArray(data.events) || !Number.isSafeInteger(data.total) || data.total < data.events.length) return;
        return { events: data.events.slice(0, GUEST_PREVIEW_LIMIT), total: data.total };
      });
      if (!controller.signal.aborted && next) setPreview(next);
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  const result = preview.status === 'ready' ? preview.data : null;
  const moreEvents = result && result.total > result.events.length;

  return (
    <div className={styles.page}>
      <header className={styles.nav}>
        <Link href="/" className={styles.brand} aria-label="PulseBLR home">
          <span><Logo /></span>PulseBLR
        </Link>
        <nav aria-label="Explore PulseBLR">
          <a href="#events">Events</a>
          <Link href="/companies">Companies</Link>
          <Link href="/digest">Weekly digest</Link>
          <a href="#how">How it works</a>
        </nav>
        <div className={styles.account}>
          <ThemeToggle />
          <Link href="/login" className={styles.signIn}>Sign in <Arrow /></Link>
        </div>
      </header>
      <main id="top">
        <section className={styles.hero} aria-labelledby="intro-heading">
          <div className={styles.copy}>
            <h1 id="intro-heading">Bengaluru<br />tech events.<br /><em>Real connections.</em></h1>
            <p>Find meetups, workshops and conferences across Bengaluru. Save your plans and swap contact cards with the people you meet.</p>
            <div className={styles.actions}>
              <a className={styles.primary} href="#events">Browse events <Arrow down /></a>
              <DirectoryGoogleButton source="home" className={styles.google} />
            </div>
          </div>
          <CardDemo demoVCard={demoVCard} />
        </section>

        <section className={styles.listings} id="events" aria-labelledby="events-heading">
          <div className={styles.sectionTitle}>
            <h2 id="events-heading">What’s coming up</h2>
            <Link href="/digest">This week’s digest <Arrow /></Link>
          </div>
          {preview.status === 'loading' && (
            <div role="status" className={styles.grid}>
              <span className="sr-only">Loading featured events</span>
              {[1, 2, 3].map(n => <Skeleton key={n} className="block h-80 rounded-2xl" />)}
            </div>
          )}
          {preview.status === 'failed' && (
            <div className={styles.notice} role="alert">
              <div><strong>Couldn’t load the event picks.</strong><p>{failureLead(preview.failure)}</p></div>
              <button type="button" onClick={() => {
                setPreview({ status: 'loading' });
                setAttempt(n => n + 1);
              }}>Try again</button>
            </div>
          )}
          {result && (result.events.length > 0 ? (
            <div className={styles.grid}>
              {result.events.map(event => <EventGridCard key={event._id} event={event} />)}
            </div>
          ) : (
            <p className={styles.notice} role="status">No upcoming tech events listed right now. Check back for new listings.</p>
          ))}
          {moreEvents && (
            <div className={styles.more}>
              <p>Sign in to browse all <strong>{result.total.toLocaleString('en-IN')} events</strong> and save your favourites.</p>
              <DirectoryGoogleButton source="home" />
            </div>
          )}
        </section>

        <section id="how" className={styles.guide} aria-labelledby="how-heading">
          <h2 id="how-heading">How it works</h2>
          <ol>
            <li>
              <h3>Find an event</h3>
              <p>Follow companies you like. Filter events by date, topic or neighbourhood and save them to your tracker.</p>
              <Link href="/companies">Explore companies <Arrow /></Link>
            </li>
            <li>
              <h3>Swap cards</h3>
              <p>Choose what’s on your card and show your QR. Guests can save your details and share theirs without an account.</p>
              <a href="#demo">Try the sample card <Arrow /></a>
            </li>
            <li>
              <h3>Follow up</h3>
              <p>Open People to see who you met, add a private note and pick a date to get back in touch.</p>
              <Link href="/login?callbackUrl=%2Fpeople">Sign in to People <Arrow /></Link>
            </li>
          </ol>
        </section>
      </main>
      <footer className={styles.footer}>
        <div>Built in Bengaluru by <a href="https://github.com/Rahul21sai">Rahul Vudumula</a></div>
        <nav aria-label="About PulseBLR">
          <InstallPrompt inline />
          <a href={`mailto:${supportEmail}`}>Support</a>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/cookies">Cookies</Link>
        </nav>
      </footer>
    </div>
  );
}
