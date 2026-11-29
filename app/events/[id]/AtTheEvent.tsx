import WorkspaceCapture from '../../components/people/WorkspaceCapture';
import { ButtonLink } from '../../components/ui';
import styles from '../../components/EventActions.module.css';

export default function AtTheEvent({ eventId, title, directions }: {
  eventId: string;
  title: string;
  directions: string | null;
}) {
  const returnTo = `/events/${eventId}#at-the-event`;
  const myCardHref = '/card?' + new URLSearchParams({ returnTo, eventId });
  return (
    <section id="at-the-event" aria-labelledby="at-the-event-title" className={`scroll-mt-24 ${styles.venuePanel}`}>
      <h2 id="at-the-event-title" className="ty-section text-[var(--ink)]">At the event</h2>
      <div className={`mt-3 grid gap-2 ${directions ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {directions && <ButtonLink href={directions} icon="directions" external tone="quiet" className={styles.venueAction}>Directions</ButtonLink>}
        <ButtonLink href={myCardHref} icon="qr_code_2" tone="quiet" className={styles.venueAction}>My card</ButtonLink>
        <WorkspaceCapture eventContext={{ id: eventId, title }} returnTo={returnTo} tone="quiet" label="Add people" className={`${styles.venueAction} ${styles.captureAction}`} />
      </div>
    </section>
  );
}
