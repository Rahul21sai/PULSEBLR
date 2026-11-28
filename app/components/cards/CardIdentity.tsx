import type { PublicCardDTO } from '@/lib/contacts/types';
import Logo from '../Logo';
import PersonPortrait from '../people/PersonPortrait';
import styles from './CardDesign.module.css';

export default function CardIdentity({ card, compact = false }: { card: PublicCardDTO; compact?: boolean }) {
  const Name = compact ? 'h2' : 'h1';

  return (
    <div className={`${styles.identity} ${compact ? styles.compact : ''}`}>
      <div className={styles.identityTop}>
        <span className={styles.wordmark}><Logo className="h-5 w-5" />PulseBLR</span>
        <PersonPortrait name={card.displayName} photoUrl={card.photoUrl} className={styles.portrait} />
      </div>
      <Name className={styles.name}>{card.displayName}</Name>
      {(card.role || card.company) && (
        <p className={styles.position}>{[card.role, card.company].filter(Boolean).join(' · ')}</p>
      )}
      {card.headline && <p className={styles.bio}>{card.headline}</p>}
      {card.eventLabel && <p className={styles.event}>{card.eventLabel}</p>}
    </div>
  );
}
