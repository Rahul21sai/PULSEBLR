'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';
import styles from './directory.module.css';

type Props = {
  onAdd: () => void;
  addDisabled: boolean;
  canSelect: boolean;
  selecting: boolean;
  onSelect: () => void;
  exporting: boolean;
  onExport: () => void;
};

export default function DirectoryActions({ onAdd, addDisabled, canSelect, selecting, onSelect, exporting, onExport }: Props) {
  const details = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);

  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      if (details.current?.open && event.target instanceof Node && !details.current.contains(event.target)) {
        details.current.open = false;
      }
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, []);

  function run(action?: () => void) {
    trigger.current?.focus();
    if (details.current) details.current.open = false;
    action?.();
  }

  return <details ref={details} className={styles.more}
    onBlur={event => {
      if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
    }}
    onKeyDown={event => {
      if (event.key === 'Escape' && event.currentTarget.open) {
        event.stopPropagation();
        event.preventDefault();
        run();
      }
    }}>
    <summary ref={trigger} className={styles.moreTrigger} aria-label="More actions" title="More actions">
      <span className="material-symbols-outlined" aria-hidden="true">more_horiz</span>
    </summary>
    <div className={styles.actionList} role="group" aria-label="Directory actions">
      <button type="button" onClick={() => run(onAdd)} disabled={addDisabled}>
        <span className="material-symbols-outlined" aria-hidden="true">person_add</span>Add person manually
      </button>
      <Link href="/folders" onClick={() => run()}>
        <span className="material-symbols-outlined" aria-hidden="true">folder</span>Folders
      </Link>
      <button type="button" onClick={() => run(onSelect)} disabled={!canSelect && !selecting}>
        <span className="material-symbols-outlined" aria-hidden="true">checklist</span>{selecting ? 'Done selecting' : 'Select people'}
      </button>
      <button type="button" onClick={() => run(onExport)} disabled={exporting || !canSelect}>
        <span className="material-symbols-outlined" aria-hidden="true">download</span>{exporting ? 'Preparing CSV…' : 'Export CSV'}
      </button>
    </div>
  </details>;
}
