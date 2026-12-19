import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { absoluteUrl } from '@/lib/canonical-origin';
import { publicSupportEmail } from '@/lib/public-support';
import AppShell from '../components/AppShell';
import { Arrow, DemoLink, FeedbackLink } from '../components/PublicNav';
import styles from './about.module.css';

const title = 'About PulseBLR | Bengaluru tech events and networking';
const description = 'See how PulseBLR helps you find Bengaluru tech meetups, plan your visits and follow up with the people you meet. Built by Rahul Vudumula.';
const url = absoluteUrl('/about');
const images = [{ url: absoluteUrl('/brand/cover'), width: 1200, height: 630 }];

export const metadata: Metadata = {
  title, description, alternates: { canonical: url },
  openGraph: { title, description, url, images, type: 'website', siteName: 'PulseBLR', locale: 'en_IN' },
  twitter: { card: 'summary_large_image', title, description, images },
};

const screens = [
  {
    name: 'Tracker',
    src: '/demo/tracker.webp',
    alt: 'PulseBLR Tracker showing saved events and their status on a phone.',
    caption: 'Save an event and track your registration.',
  },
  {
    name: 'People',
    src: '/demo/people.webp',
    alt: 'PulseBLR People showing a collection of sample contact cards on a phone.',
    caption: 'Record who you met and when to follow up.',
  },
];

export default function AboutPage() {
  return (
    <AppShell title="About">
      <div className={styles.page}>
        <section className={styles.intro} aria-labelledby="about-title">
          <div className={styles.copy}>
            <p className={styles.label}>About PulseBLR</p>
            <h1 id="about-title">Discover events.<br />Meet people.<br /><em>Build relationships.</em></h1>
            <p>Preview a few Bengaluru tech meetups, workshops and conferences. Sign in to search
              the full calendar, get registration links and keep your plans in Tracker.</p>
            <p>PulseBLR uses Anthropic’s Claude Sonnet 5.5 to classify event listings by topic so you can
              find meetups that match your interests.</p>
            <p>At the venue, show your QR card. If you enable guest replies, the person you meet can
              save your details and send theirs to your People list without an account.</p>
            <div className={styles.actions}>
              <Link className={styles.button} href="/events">Preview events <Arrow /></Link>
              <DemoLink className={styles.link} />
            </div>
          </div>
          <div className={styles.screens} role="group" aria-label="PulseBLR on a phone with sample data">
            {screens.map(screen => (
              <figure key={screen.name}>
                <a href={screen.src} aria-label={`View full-size ${screen.name} screenshot`}>
                  <Image unoptimized src={screen.src} alt={screen.alt} width={390} height={844} />
                </a>
                <figcaption><strong>{screen.name}</strong>{screen.caption}</figcaption>
              </figure>
            ))}
          </div>
        </section>
        <section className={styles.founder} aria-labelledby="founder">
          <div>
            <h2 id="founder">Built by Rahul</h2>
            <p>Naga Sai Rahul Vudumula is a developer based in Bengaluru. He built PulseBLR
              to keep event plans, contact cards and follow-up notes together.</p>
            <a className={styles.link} href="https://github.com/Rahul21sai/PULSEBLR">
              View the project on GitHub <Arrow />
            </a>
          </div>
          <div id="feedback">
            <h2>Help improve PulseBLR</h2>
            <p>Spotted a duplicate or a missing meetup? Email the event link and what needs changing.</p>
            <FeedbackLink email={publicSupportEmail()} className={styles.link} />
          </div>
        </section>
      </div>
    </AppShell>
  );
}
