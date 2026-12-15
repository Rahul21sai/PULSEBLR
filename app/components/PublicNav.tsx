'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { loginHref } from '@/lib/auth-callback-url';
import InstallPrompt from './InstallPrompt';
import Logo from './Logo';
import ThemeToggle from './ThemeToggle';
import { SignInLink } from './NavBar';
import { useEventReturnLink } from './EventReturn';
import styles from './PublicNav.module.css';

export function Arrow() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 12h16m-7-7 7 7-7 7" />
    </svg>
  );
}

export function PublicHeader() {
  const pathname = usePathname();
  const directory = useEventReturnLink('directory');
  const events = pathname === '/events' || pathname.startsWith('/events/');

  return (
    <header className={styles.nav}>
      <Link href="/" className={styles.brand} aria-label="PulseBLR home">
        <span><Logo /></span>PulseBLR
      </Link>
      <nav aria-label="Explore PulseBLR">
        <Link href="/events" {...directory} aria-current={events ? 'location' : undefined}>Events</Link>
        <Link href="/companies" aria-current={pathname === '/companies' ? 'page' : undefined}>Companies</Link>
        <Link href="/digest" aria-current={pathname === '/digest' ? 'page' : undefined}>
          <span className={styles.wide}>Weekly digest</span><span className={styles.compact}>Digest</span>
        </Link>
        <Link href="/#demo">Card demo</Link>
        <Link className={styles.wide} href="/#how">How it works</Link>
        <Link className={styles.wide} href="/about" aria-current={pathname === '/about' ? 'page' : undefined}>About</Link>
      </nav>
      <div className={styles.account}>
        <ThemeToggle />
        <SignInLink className={styles.signIn}>Sign in <Arrow /></SignInLink>
      </div>
    </header>
  );
}

export function PublicFooter({ supportEmail }: { supportEmail?: string }) {
  return (
    <footer className={styles.footer}>
      <div>Built in Bengaluru by <a href="https://github.com/Rahul21sai">Rahul Vudumula</a></div>
      <nav aria-label="About PulseBLR">
        <InstallPrompt inline />
        <Link href="/about">About</Link>
        {supportEmail && <a href={`mailto:${supportEmail}`}>Support</a>}
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
        <Link href="/cookies">Cookies</Link>
      </nav>
    </footer>
  );
}

export function FeedbackLink({ email, className }: { email: string; className: string }) {
  return (
    <a className={className} href={`mailto:${email}?subject=PulseBLR%20feedback`}>
      Send feedback <Arrow />
    </a>
  );
}

export function DemoLink({ className }: { className?: string }) {
  return (
    <a className={className} href="/demo/pulseblr.mp4" type="video/mp4">
      <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="currentColor">
        <path d="M4 2.8a.8.8 0 0 1 1.2-.7l12 7.2a.8.8 0 0 1 0 1.4l-12 7.2A.8.8 0 0 1 4 17.2Z" />
      </svg>
      Watch the 30-second demo
    </a>
  );
}

/** Give signed-out readers a direct sign-in link back to the chosen personal feature. */
export function MemberLink({ href, className, guestLabel, memberLabel }: {
  href: string; className?: string; guestLabel: string; memberLabel: string;
}) {
  const { data } = useSession();
  const member = Boolean(data?.user?.id);
  return (
    <Link href={member ? href : loginHref(href)} className={className}>
      {member ? memberLabel : guestLabel}
    </Link>
  );
}
