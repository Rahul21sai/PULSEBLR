import Link from 'next/link';
import { relativeTime, shortDateIST } from '@/lib/format';
import type { PersonDTO } from '@/lib/person-types';
import CardIdentity from './CardIdentity';
import CardTilt from './CardTilt';
import styles from './CardDesign.module.css';

type Props = {
  people: PersonDTO[];
  returnTo: string;
  encounterFor: (person: PersonDTO) => { lead: string | null; when: string | null };
};

export default function CollectedCards({ people, returnTo, encounterFor }: Props) {
  return (
    <ul aria-label="People" className={styles.collection}>
      {people.map(person => {
        const { _id, displayName, company, role, headline, photoUrl, nextActionAt, lastInteractionAt } = person;
        const { lead, when } = encounterFor(person);
        const overdue = nextActionAt && new Date(nextActionAt) <= new Date();
        const lastContact = lastInteractionAt && shortDateIST(lastInteractionAt) !== when
          ? `Last contact ${relativeTime(lastInteractionAt)}` : null;
        const context = lead || lastContact || 'No encounter recorded yet';
        const followUp = nextActionAt && (overdue ? 'Follow up now' : `Follow up ${shortDateIST(nextActionAt)}`);
        const status = followUp || (person.isTargetCompany && 'Target company')
          || (when && person.eventCount > 1 && `Met at ${person.eventCount} events`);

        return (
          <CardTilt as="li" key={_id} className={styles.collectedCard}>
            <Link href={`/people/${_id}?returnTo=${encodeURIComponent(returnTo)}`}
              aria-label={`Open ${displayName}`} aria-describedby={`card-context-${_id}`} className={styles.collectedLink}>
              <CardIdentity card={{ displayName, company, role: role || headline, photoUrl }} compact collected />
            </Link>
            <div className={styles.recall}>
              <div id={`card-context-${_id}`}>
                <p className={styles.encounter} title={context}>{context}</p>
                <div className={styles.timeline}>
                  {when && <span>{when}</span>}
                  {lead && lastContact && <span>{lastContact}</span>}
                  {status && <span className={overdue ? styles.due : undefined}>{status}</span>}
                </div>
              </div>
              {person.linkedin && (
                <a href={person.linkedin} target="_blank" rel="noopener noreferrer" className={styles.linkedin}
                  aria-label={`Open ${displayName} on LinkedIn`}>
                  LinkedIn <span aria-hidden="true" className="material-symbols-outlined">open_in_new</span>
                </a>
              )}
            </div>
          </CardTilt>
        );
      })}
    </ul>
  );
}
