import Link from 'next/link';
import type { PersonDTO } from '@/lib/person-types';
import CardIdentity from './CardIdentity';
import styles from './CardDesign.module.css';

export default function CollectedCards({ people, returnTo }: { people: PersonDTO[]; returnTo: string }) {
  return (
    <ul aria-label="People" className={styles.collection}>
      {people.map(({ _id, displayName, company, role, headline, photoUrl }) => (
        <li key={_id}>
          <Link href={`/people/${_id}?returnTo=${encodeURIComponent(returnTo)}`} aria-label={`Open ${displayName}`} className={styles.collectedLink}>
            <CardIdentity card={{ displayName, company, role, headline, photoUrl }} compact collected />
          </Link>
        </li>
      ))}
    </ul>
  );
}
