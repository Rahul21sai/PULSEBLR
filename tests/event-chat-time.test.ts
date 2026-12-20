import { describe, expect, it } from 'vitest';
import { parseChatTime } from '@/lib/events/event-chat-time';

describe('Ask Pulse start times in IST', () => {
  it('keeps the date and other constraints while removing only the time clause', () => {
    expect(parseChatTime('On January 9, 2027, show free in-person events that start at or after 2 pm.'))
      .toEqual({ rest: 'On January 9, 2027, show free in-person events.', after: 840 });
    expect(parseChatTime('Show all events on January 16, 2027 that start before 10:15 AM, in any format and at any price.'))
      .toEqual({ rest: 'Show all events on January 16, 2027, in any format and at any price.', before: 615 });
    expect(parseChatTime('Any start time on that same date is fine. Which events include food?'))
      .toEqual({ rest: 'on that same date is fine. Which events include food?', clear: true });
  });

  it.each([
    ['after 2pm', { after: 841 }],
    ['starting before 11 AM', { before: 660 }],
    ['at or before 10:15 am', { before: 616 }],
    ['at 12 AM', { after: 0, before: 1 }],
    ['at 12:15 p.m.', { after: 735, before: 736 }],
    ['at 14:30 IST', { after: 870, before: 871 }],
    ['at or after 00:00', { after: 0 }],
    ['at or before 23:59', { before: 1440 }],
    ['after 09:00 and before 11:45', { after: 541, before: 705 }],
  ])('understands %s', (input, bounds) => {
    expect(parseChatTime(input)).toEqual({ rest: '', ...bounds });
  });

  it.each(['after January 9', 'after 11', 'Jan 9 2027', 'before 10:60 AM', 'at 12:30:05',
    'at 13 pm', 'at 24:00', 'at 0 AM', 'at 2 pm to 5 pm', 'at 2 pm or 4 pm', 'after work',
    'after 9 am or before 6 pm', 'at 3pm–4pm', 'meetups ending at 4pm'])('leaves "%s" alone', input => {
    expect(parseChatTime(input)).toEqual({ rest: input });
  });
});
