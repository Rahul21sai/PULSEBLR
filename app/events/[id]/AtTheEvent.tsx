import WorkspaceCapture from '../../components/people/WorkspaceCapture';
import { ButtonLink } from '../../components/ui';

export default function AtTheEvent({ eventId, title, directions }: {
  eventId: string;
  title: string;
  directions: string | null;
}) {
  const returnTo = `/events/${eventId}#at-the-event`;
  const action = 'min-h-14 flex-col gap-1 px-2';
  return (
    <section id="at-the-event" aria-labelledby="at-the-event-title" className="mt-6 scroll-mt-24 border-y border-[var(--rule)] py-4">
      <h2 id="at-the-event-title" className="ty-section text-[var(--ink)]">At the event</h2>
      <div className={`mt-3 grid gap-2 ${directions ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {directions && <ButtonLink href={directions} icon="directions" external tone="quiet" className={action}>Directions</ButtonLink>}
        <ButtonLink href={`/card?returnTo=${encodeURIComponent(returnTo)}`} icon="qr_code_2" tone="quiet" className={action}>My card</ButtonLink>
        <WorkspaceCapture eventContext={{ id: eventId, title }} returnTo={returnTo} label="Add people" className={action} />
      </div>
    </section>
  );
}
