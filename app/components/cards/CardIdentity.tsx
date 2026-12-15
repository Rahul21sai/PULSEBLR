import type { PublicCardDTO } from '@/lib/contacts/types';
import Logo from '../Logo';
import CardTilt from './CardTilt';
import PersonPortrait from '../people/PersonPortrait';
import styles from './CardDesign.module.css';

// Fine engraved lines echo the mark. Only the central trace moves, never the QR.
function PulseTrace() {
  return (
    <svg aria-hidden="true" className={styles.trace} viewBox="0 0 400 90" preserveAspectRatio="none"
      stroke="currentColor" strokeWidth=".8" fill="none">
      {Array.from({ length: 13 }, (_, i) => (
        <path key={i} pathLength="1"
          d={`M-2 ${41 + 3 * i} C95 ${44 + 3 * i} 117 ${95 - 3 * i} 164 ${47 + 2 * i} S202 ${-6 + 5 * i} 228 ${40 + 3 * i} S266 ${52 + i} 291 ${55 + i} S373 ${78 - i} 402 ${50 + 3 * i}`} />
      ))}
    </svg>
  );
}

export default function CardIdentity({ card, compact = false, collected = false }: {
  card: PublicCardDTO;
  compact?: boolean;
  collected?: boolean;
}) {
  // Collected cards already tilt as a unit with their encounter details.
  const Surface = collected ? 'div' : CardTilt;
  const Name = compact ? 'h2' : 'h1';
  const place = [card.company, card.location].filter(Boolean).join(' · ');

  return (
    <Surface className={`${styles.identity} ${compact ? styles.compact : ''} ${collected ? styles.collected : ''}`}
      data-stock={card.cardStyle ?? 'jade'}>
      <div className={styles.identityTop}>
        <PulseTrace />
        <PersonPortrait name={card.displayName} photoUrl={card.photoUrl} className={styles.portrait} />
        {collected
          ? <svg className={styles.openArrow} aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M6 18 18 6M6 6h12v12" /></svg>
          : <span className={styles.wordmark}><Logo className="h-5 w-5" />PulseBLR</span>}
      </div>
      <Name className={styles.name}>{card.displayName}</Name>
      {card.role && <p className={styles.position} title={collected ? card.role : undefined}>{card.role}</p>}
      {card.headline && card.headline !== card.role && <p className={styles.bio}>{card.headline}</p>}
      {place && <p className={styles.place} title={collected ? place : undefined}>{place}</p>}
      {card.eventLabel && <p className={styles.event}>{card.eventLabel}</p>}
    </Surface>
  );
}
