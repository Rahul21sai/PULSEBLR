import { describe, expect, it } from 'vitest';
import { selectedEventEncounter } from '@/lib/people/workspace-context';
import type { InteractionDTO } from '@/lib/person-types';

const selected = { id: 'selected', title: 'Selected meetup' };
const met: InteractionDTO = { _id: '1', kind: 'met', at: '2026-10-27T10:00:00.000Z', eventId: 'other', eventTitle: 'Another meetup' };

describe('selected event People summary', () => {
  it('names the selected context rather than the newest unrelated encounter', () => {
    expect(selectedEventEncounter(selected, [met])).toEqual({ lead: 'Met at Selected meetup', when: null });
  });

  it('uses only a matching met encounter for its date', () => {
    expect(selectedEventEncounter(selected, [
      { ...met, _id: 'note', kind: 'note', eventId: selected.id },
    ])).toEqual({ lead: 'Met at Selected meetup', when: null });
  });

  it('uses the actual matching event start date when it is available', () => {
    expect(selectedEventEncounter(selected, [met, {
      ...met, _id: 'matching', eventId: selected.id, eventStartAt: '2026-10-20T13:00:00.000Z',
    }])).toEqual({ lead: 'Met at Selected meetup', when: '20 Oct' });
  });
});
