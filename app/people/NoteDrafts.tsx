'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';

type DraftStore = {
  drafts: ReadonlyMap<string, string>;
  update: (personId: string, value: string, ifUnchanged?: string) => void;
};

const DraftContext = createContext<DraftStore | null>(null);

// Keep notes in memory while navigating between profiles. Leaving People or
// switching accounts discards the store, so no private text goes into web storage.
export function NoteDrafts({ children }: { children: ReactNode }) {
  const [drafts, setDrafts] = useState(new Map<string, string>());
  function update(personId: string, value: string, ifUnchanged?: string) {
    setDrafts(current => {
      if (ifUnchanged !== undefined && current.get(personId) !== ifUnchanged) return current;
      const next = new Map(current);
      if (value) next.set(personId, value);
      else next.delete(personId);
      return next;
    });
  }
  return <DraftContext.Provider value={{ drafts, update }}>{children}</DraftContext.Provider>;
}

export function useNoteDraft(personId: string) {
  const store = useContext(DraftContext);
  if (!store) throw new Error('A note draft needs the People layout');
  return {
    noteDraft: store.drafts.get(personId) ?? '',
    setNoteDraft: (value: string) => store.update(personId, value),
    clearSavedDraft: (saved: string) => store.update(personId, '', saved),
  };
}
