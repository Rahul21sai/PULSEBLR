import { useId } from 'react';
import styles from './CardDesign.module.css';

export default function GuestRepliesToggle({ enabled, busy, onChange }: {
  enabled: boolean;
  busy: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const description = useId();
  return (
    <label className={styles.guestToggle}>
      <span>
        <span className="text-sm font-bold text-[var(--ink)]">Allow guest replies</span>
        <span id={description} className="ty-meta mt-1 block">
          {enabled
            ? 'Anyone with your card link or QR can send their details directly to People without signing in.'
            : 'Turn on replies for anyone with your card link, or use Exchange cards for a one-time invite.'}
        </span>
      </span>
      <span className="toggle-wrap shrink-0">
        <input type="checkbox" aria-label="Allow guest replies" aria-describedby={description} checked={enabled}
          disabled={busy} onChange={event => onChange(event.target.checked)} />
        <span className="toggle-track" />
      </span>
    </label>
  );
}
