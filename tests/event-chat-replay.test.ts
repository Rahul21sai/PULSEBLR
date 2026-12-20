import { expect, it } from 'vitest';
import { chatIntent, searchEventChat, type ChatIntent, type EventChatEvent } from '@/lib/events/event-chat';

// Small calendar matching the 20 December production check. Higher scores
// deliberately compete with chronological order, including across page breaks.
const now = new Date('2026-12-20T14:00:00Z');
const date = (day: number) => '2027-01-' + String(day).padStart(2, '0');
const at = (day: number, time: string) => date(day) + 'T' + time + ':00+05:30';
function event(id: string, day: number, time: string, fields: Partial<EventChatEvent> = {}): EventChatEvent {
  return {
    _id: id, title: 'Event ' + id, startDateTime: at(day, time), format: 'offline', isFree: true,
    hasFood: 'unknown', connectionScore: id.charCodeAt(0), ...fields,
  };
}
const calendar = [
  event('A', 9, '10:30', { area: 'Whitefield' }),
  event('B', 9, '12:00', { area: 'HSR Layout', endDateTime: at(10, '15:00'), hasFood: 'yes' }),
  event('C', 9, '14:00', { area: 'Outer Ring Road', hasFood: 'yes' }),
  event('D', 9, '14:00', { area: 'HSR Layout' }),
  event('E', 9, '14:30', { isFree: null }),
  event('F', 16, '09:00', { hasFood: 'yes' }),
  event('G', 16, '10:00', { area: 'Koramangala', hasFood: 'yes' }),
  event('H', 16, '10:30', { title: 'Python Meetup', hasFood: 'no' }),
  event('I', 16, '11:00'),
  event('J', 22, '09:00', { endDateTime: at(23, '17:00') }),
  event('K', 23, '09:00'),
  event('L', 23, '10:00'),
  event('M', 23, '10:00', { title: 'Zero to Rust', isFree: null }),
  event('N', 23, '10:30', { title: 'Rustacean meetup', tags: ['Rust'], isFree: null }),
  event('O', 23, '15:00', { format: 'online', isFree: null }),
  event('P', 23, '16:00'),
  event('Q', 23, '17:00', { area: 'HSR Layout' }),
];

// Simulate gateway patches, including coarse periods and literal food words
// from older clients. The server can still recover the original request.
const turns: [string, ChatIntent, string][] = [
  ['Show free in-person events from January 9 through January 10, 2027, earliest first.',
    { from: date(9), through: date(10), free: true, format: 'offline', order: 'soonest' }, 'ABCD'],
  ['Of those, only show the ones that start in the morning.', { period: 'morning' }, 'A'],
  ['Switch to the afternoon instead, with the same dates and budget.', { period: 'afternoon' }, 'BCD'],
  ['Now keep only those in HSR Layout.', { area: 'HSR Layout' }, 'BD'],
  ['What about Whitefield instead? Keep the afternoon requirement.', { area: 'Whitefield', period: 'afternoon' }, ''],
  ['Keep Whitefield, but I can make the morning now. What do you have?', { area: 'Whitefield', period: 'morning' }, 'A'],
  ['List all events on January 16, 2027.', { from: date(16) }, 'FGHI'],
  ['Which of those are about Python? Keep just the Python meetups.', { words: ['python'], kind: 'Meetup' }, 'H'],
  ['List all events on January 23, 2027, sorted by start time.', { from: date(23), order: 'soonest' }, 'JKLMNOPQ'],
  ['List all events on January 23, 2027.', { from: date(23) }, 'JKLMNOPQ'],
  ['Which of those can I attend online? Please exclude in-person events.', { format: 'online' }, 'O'],
  ['Switch to in-person events instead on the same day, and show just the ones about Rust.',
    { format: 'offline', words: ['rust'] }, 'MN'],
  ['Keep the Rust topic and date. Which ones are confirmed free?', { free: true }, ''],
  ['List all events on January 16, 2027, sorted by start time.', { from: date(16), order: 'soonest' }, 'FGHI'],
  ['List all events on January 10, 2027.', { from: date(10) }, 'B'],
  ['On January 9, 2027, show free in-person events that start at or after 2 pm.',
    { from: date(9), free: true, format: 'offline' }, 'CD'],
  ['Actually, only show those that start before 11 AM, same day and same budget.', { period: 'morning' }, 'A'],
  ['Show all events on January 16, 2027 that start before 10:15 AM, in any format and at any price.',
    { from: date(16), format: null, free: null, period: 'morning' }, 'FG'],
  ['Any start time on that same date is fine. Which events include food?', { words: ['food'] }, 'FG'],
  ['On January 16, 2027, list free events marked “Food included” in Koramangala.',
    { from: date(16), area: 'Koramangala', free: true, words: ['food', 'included'] }, 'G'],
];

type Turn = [string, ChatIntent | null];
const more: Turn = ['Show more', null];
function replay(history: Turn[]) {
  const recent = history.slice(-10);
  return searchEventChat(calendar, recent.map(([question]) => question), now, recent.map(([, patch]) => patch));
}

const history: Turn[] = [];
for (const [question, patch, expected] of turns) {
  history.push([question, chatIntent(patch, question)]);
  const snapshot = history.slice();
  it('replays the calendar search: ' + question, () => {
    expect(snapshot.at(-1)?.[1]).not.toBeNull();
    const first = replay(snapshot);
    const ids = first.events.map(e => e._id);
    expect(first.suggestions.includes('Show more')).toBe(expected.length > 4);
    if (expected.length > 4) {
      const second = replay([...snapshot, more]);
      expect(second.suggestions).not.toContain('Show more');
      ids.push(...second.events.map(e => e._id));
    }
    if (patch.order !== 'soonest') ids.sort();
    expect(ids.join('')).toBe(expected);
  });
  if (expected.length > 4) history.push(more);
}
