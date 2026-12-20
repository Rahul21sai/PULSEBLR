import { describe, expect, it } from 'vitest';
import { chatIntent, searchEventChat, type EventChatEvent } from '@/lib/events/event-chat';

// Friday in Bengaluru, Thursday in UTC. Dates below are IST unless explicitly marked otherwise.
const now = new Date('2026-12-17T19:30:00Z');
const when = (day: number, time = '18:30') => '2026-12-' + day + 'T' + time + ':00+05:30';
function listing(id: string, props: Partial<EventChatEvent> = {}): EventChatEvent {
  return {
    _id: id, title: 'Event ' + id, startDateTime: when(19), isTechEvent: true,
    category: ['AI/ML', 'Meetup'], area: 'Indiranagar', format: 'offline', isFree: true,
    ...props,
  };
}
function ids(events: EventChatEvent[], ...messages: string[]) {
  return searchEventChat(events, messages, now).events.map(event => event._id);
}

describe('event chat', () => {
  it('honours date-list sorting without dropping scope on explicit refinements', () => {
    const list = [listing('early', { startDateTime: when(19, '09:00'), area: 'Whitefield' }),
      listing('late', { connectionScore: 99 })];
    expect(ids(list, 'Meetups in Indiranagar', 'List all events on Dec 19, sorted by start time'))
      .toEqual(['early', 'late']);
    expect(ids(list, 'Meetups in Indiranagar', 'Only those events on Dec 19, earliest first')).toEqual(['late']);
    expect(ids(list, 'Rust meetups', 'List all events on Dec 19 sorted by connections')).toEqual(['late', 'early']);
  });

  it('compares known IST starts at minute precision and replaces or clears a cutoff', () => {
    const list = [listing('one', { startDateTime: '2026-12-19T08:30:00Z' }),
      listing('two', { startDateTime: when(19, '14:01') }),
      listing('tba', { dateOnlyStart: true })];
    expect(ids(list, 'At or after 2 pm')).toEqual(['one', 'two']);
    expect(ids(list, 'After 2 pm')).toEqual(['two']);
    expect(ids(list, 'Before 14:01')).toEqual(['one']);
    expect(ids(list, 'After 2 pm', 'At 14:00')).toEqual(['one']);
    expect(ids(list, 'After 2 pm', 'Afternoon')).toEqual(['one', 'two']);
    expect(ids(list, 'Before 14:01', 'Any start time')).toHaveLength(3);
  });

  it('uses confirmed food information independently of ticket price or title', () => {
    const list = [listing('meal', { hasFood: 'yes', isFree: false }),
      listing('none', { hasFood: 'no' }), listing('unknown', { hasFood: 'unknown', title: 'Food included' }),
      listing('missing')];
    expect(ids(list, 'Events with food included')).toEqual(['meal']);
    expect(ids(list, 'Free events with food')).toEqual([]);
    expect(ids(list, 'Food included', 'No food preference')).toHaveLength(4);
    expect(chatIntent({ food: 'yes' }, 'with food')).toBeNull();
    expect(searchEventChat(list, ['Meals provided'], now, [{ food: true }]).events).toEqual([list[0]]);
  });

  it('recognises developer phrasing and repeated topic aliases while retaining specific technologies', () => {
    const list = [listing('ai'), listing('remote', { format: 'online' }),
      listing('other', { category: ['Meetup'], area: 'Whitefield' }),
      listing('rust', { category: ['Meetup'], area: 'Whitefield', tags: ['Rust'] })];
    expect(ids(list, 'I want to meet other machine learning developers in person in Bengaluru. What AI events would you recommend?'))
      .toEqual(['ai']);
    expect(ids(list, 'Show me developer meetups near Whitefield')).toEqual(['other', 'rust']);
    expect(ids(list, 'Show me Rust developer meetups near Whitefield')).toEqual(['rust']);
  });

  it('refines earlier filters across complete IST months with or without a year', () => {
    const jan = '2027-01-01T00:00:00+05:30';
    const list = [listing('dec'), listing('first', { startDateTime: jan }),
      listing('last', { startDateTime: '2027-01-31T23:59:59+05:30' }),
      listing('feb', { startDateTime: '2027-02-01T00:00:00+05:30' }),
      listing('paid', { startDateTime: jan, isFree: false }), listing('online', { startDateTime: jan, format: 'online' })];
    for (const refinement of ['Only those happening in January 2027', 'in January', 'Jan 2027']) {
      expect(ids(list, 'Find free in-person AI events', refinement)).toEqual(['first', 'last']);
    }
    expect(ids(list, 'December events')).toEqual(['dec']);
    expect(ids(list, 'January 2026')).toEqual([]);
  });

  it('starts a date listing across areas and event kinds even after a narrower search', () => {
    const startDateTime = '2027-01-09T12:00:00+05:30';
    const list = [
      listing('hack', { startDateTime, category: ['Hackathon'], area: 'HSR Layout' }),
      listing('meet', { startDateTime, area: 'Whitefield' }),
      listing('other-day', { startDateTime: '2027-01-10T00:00:00+05:30' }),
    ];
    const history = ['Meetups in Indiranagar', 'hello'];
    for (const request of ['on the 9th jan list out evetns', 'on the 9th jan list out events',
      'List events for January 9', 'What events are happening on 9 January 2027?']) {
      const messages = [...history, request];
      const stale = { area: 'Indiranagar', kind: 'Meetup' };
      expect(ids(list, ...messages), request).toEqual(['hack', 'meet']);
      for (const intent of [null, { from: '2027-01-09' }, { ...stale, from: '2027-01-09' }, { from: '2026-01-09' }]) {
        const answer = searchEventChat(list, messages, now, [stale, null, intent]);
        expect(answer.events, request).toEqual(list.slice(0, 2));
        expect(answer.reply).not.toMatch(/Meetup|Indiranagar/);
      }
    }
    expect(ids(list, 'on the 9th jan list out events', 'In Whitefield')).toEqual(['meet']);
    expect(searchEventChat(list, ['List events on 31 Feb'], now, [{ from: '2027-01-09' }]).reply)
      .toContain('isn’t on the calendar');
  });

  it('retains earlier filters when the date is a refinement', () => {
    const startDateTime = '2027-01-09T12:00:00+05:30';
    const list = [listing('match', { startDateTime }), listing('other', { startDateTime, area: 'HSR Layout' })];
    for (const followUp of ['only those on Jan 9', 'show those events on 9 Jan', 'only show those in January 2027']) {
      const messages = ['Meetups in Indiranagar', followUp];
      expect(ids(list, ...messages)).toEqual(['match']);
      expect(searchEventChat(list, messages, now, [null, { from: '2027-01-09' }]).events).toEqual([list[0]]);
    }
  });

  it('finds a multi-day conference on the final day and drops it the following day', () => {
    const rows = [listing('summit', { startDateTime: when(18), endDateTime: when(19) })];
    expect(ids(rows, 'Events tomorrow')).toEqual(['summit']);
    expect(ids(rows, 'Day after tomorrow')).toEqual([]);
  });

  it('validates model choices, dates and literal words before reuse', () => {
    for (const bad of [{}, [], '$where', { topic: 'unknown' }, { words: ['invented'] },
      { through: '2026-12-19' }, { from: '2026-02-30' }, { from: '2026-12-20', through: '2026-12-19' },
      { format: { $ne: null } }, { area: 'Mumbai' }, { free: 'false' }, { company: 'MadeUp' }]) {
      expect(chatIntent(bad, 'Rust meetups')).toBeNull();
    }
    expect(chatIntent({ words: ['rust'] }, 'Rust meetups')).toEqual({ words: ['rust'] });
  });

  it('replays AI date ranges and local follow-ups, retaining open matches only', () => {
    const list = [listing('local'), listing('sold', { soldOut: true }),
      listing('later', { startDateTime: when(21) }), listing('other', { area: 'Whitefield' }),
      listing('virtual', { format: 'online', startDateTime: when(20) })];
    const intent = { from: '2026-12-19', through: '2026-12-20', area: 'Indiranagar' };
    expect(searchEventChat(list, ['Around Indiranagar on 19–20 Dec', 'in person'], now, [intent, null])
      .events.map(item => item._id)).toEqual(['local']);
    expect(searchEventChat(list, ['19–20 Dec', 'Just remote'], now, [intent, { format: 'online' }])
      .events.map(item => item._id)).toEqual(['virtual']);
  });

  it('intersects area, gathering, topic, price and weekend instead of returning partial matches', () => {
    const list = [
      listing('winner'), listing('wrong-place', { area: 'Whitefield' }),
      listing('wrong-topic', { category: ['Meetup', 'Web/Mobile'] }),
      listing('wrong-kind', { category: ['AI/ML', 'Conference'] }),
      listing('paid', { isFree: false }), listing('tba', { isFree: null, price: 0 }),
      listing('wrong-day', { startDateTime: when(21) }),
    ];
    expect(ids(list, 'Find free AI meetups this weekend in Indiranagar')).toEqual(['winner']);
    expect(ids(list, 'AI meetups', 'Free only', 'This weekend', 'in Indira Nagar')).toEqual(['winner']);
  });

  it('changes one preference at a time and drops the physical area for an online-only refinement', () => {
    const list = [listing('local'), listing('virtual', { format: 'online', area: undefined }),
      listing('paid', { format: 'online', isFree: false }),
      listing('later', { startDateTime: when(22), format: 'online' })];
    const first = 'Free AI meetups in Indiranagar this weekend';
    expect(ids(list, first, 'Only online')).toEqual(['virtual']);
    expect(ids(list, first, 'Only online', 'How about next week?')).toEqual(['later']);
    expect(ids(list, first, 'Only online', 'Paid instead')).toEqual(['paid']);
    expect(ids(list, first, 'Only online', 'Start over')).toHaveLength(4);
  });

  it('keeps today, tomorrow, weekdays and Monday-to-Sunday windows in IST', () => {
    const list = [listing('today', { startDateTime: when(18) }),
      listing('sat', { startDateTime: '2026-12-18T18:30:00Z' }),
      listing('sun', { startDateTime: when(20, '23:59') }),
      listing('mon', { startDateTime: when(21, '00:00') }),
      listing('outside', { startDateTime: when(28) })];
    expect(ids(list, 'Today')).toEqual(['today']);
    expect(ids(list, 'This evening')).toEqual(['today']);
    expect(ids(list, 'Day after tomorrow')).toEqual(['sun']);
    expect(ids(list, 'Tomorrow')).toEqual(['sat']);
    expect(ids(list, 'Saturday')).toEqual(['sat']);
    expect(ids(list, 'This weekend')).toEqual(['sat', 'sun']);
    expect(ids(list, 'Next week')).toEqual(['mon']);
    expect(searchEventChat(list, ['This weekend'], new Date(when(20, '00:01'))).events).toEqual([list[2]]);
  });

  it('resolves exact dates in IST and rejects impossible dates instead of rolling them over', () => {
    const list = [listing('eve', { startDateTime: when(21, '23:59') }),
      listing('day', { startDateTime: '2026-12-21T18:30:00Z' }),
      listing('jan', { startDateTime: '2027-01-02T08:00:00Z' })];
    for (const date of ['December 22', '22 Dec', '22nd of December 2026', '2026-12-22']) {
      expect(ids(list, 'AI meetups on ' + date)).toEqual(['day']);
    }
    expect(ids(list, 'Jan 2nd')).toEqual(['jan']);
    expect(ids(list, 'January 2, 2026')).toEqual([]);
    const invalid = searchEventChat(list, ['31 February'], now);
    expect(invalid.events).toEqual([]);
    expect(invalid.reply).toContain('date');
  });

  it('uses start times, excluding time-TBA cards from time-specific requests', () => {
    const list = [listing('tba', { dateOnlyStart: true }), listing('morning', { startDateTime: when(19, '11:59') }),
      listing('noon', { startDateTime: when(19, '12:00') }), listing('evening', { startDateTime: when(19, '17:00') })];
    expect(ids(list, 'Tomorrow morning')).toEqual(['morning']);
    expect(ids(list, 'Afternoon')).toEqual(['noon']);
    expect(ids(list, 'Tomorrow evening')).toEqual(['evening']);
  });

  it('finds conference hosts by registry alias, topic and Bengaluru neighbourhood', () => {
    const list = [
      listing('summit', { companies: ['Amazon'], category: ['Conference', 'Cloud/DevOps'], area: 'HSR Layout', tier: 'flagship' }),
      listing('workshop', { companies: ['Amazon'], category: ['Workshop', 'Cloud/DevOps'], area: 'HSR Layout' }),
      listing('meetup', { organizer: 'Atlassian Community', area: undefined, venue: 'Koramangala Social' }),
    ];
    expect(ids(list, 'AWS conferences in HSR')).toEqual(['summit']);
    expect(ids(list, 'Show flagship events')).toEqual(['summit']);
    expect(ids(list, 'Meetups by Atlassian in Koramangala')).toEqual(['meetup']);
    expect(ids(list, 'Cloud workshops')).toEqual(['workshop']);
  });

  it('keeps required literal words, including programming-language punctuation', () => {
    const list = [listing('rust', { tags: ['Rust'] }), listing('java', { title: 'JavaScript for beginners' }),
      listing('cpp', { title: 'C++ builders' }), listing('cs', { title: 'C# developers' })];
    expect(ids(list, 'Rust events')).toEqual(['rust']);
    expect(ids(list, 'Java events')).toEqual([]);
    expect(ids(list, 'C++')).toEqual(['cpp']);
  });

  it('never recommends invalid, closed, expired or non-tech listings and keeps ongoing ones', () => {
    const list = [
      listing('past', { startDateTime: when(17) }), listing('full', { soldOut: true }),
      listing('closed', { registrationDeadline: '2026-12-17' }),
      listing('nontech', { isTechEvent: false }), listing('cancelled', { tags: ['__cancelled'] }),
      listing('postponed', { tags: ['__postponed'] }), listing('invalid', { startDateTime: 'bad-date' }),
      listing('ongoing', { startDateTime: when(17, '23:30'), endDateTime: when(18, '03:30') }),
    ];
    expect(ids(list, 'Show me events today')).toEqual(['ongoing']);
    expect(ids(list, 'Show me events')).toEqual(['ongoing']);
  });

  it('ranks, pages through distinct results and returns the original objects without mutating them', () => {
    const list = Array.from({ length: 6 }, (_, i) => listing(String(i), { connectionScore: i, attendeeCount: 10 - i }));
    list.push({ ...list[0] }, { ...list[1], _id: 'duplicate-source' });
    const first = searchEventChat(list, ['AI meetups'], now);
    expect(first.events).toEqual([list[5], list[4], list[3], list[2]]);
    expect(first.events[0]).toBe(list[5]);
    expect(first.suggestions).toContain('Show more');
    expect(ids(list, 'AI meetups', 'show more')).toEqual(['1', '0']);
    expect(ids(list, 'AI meetups', 'show more', 'more')).toEqual([]);
    expect(ids(list, 'Most popular AI meetups')[0]).toBe('0');
    expect(list[0]._id).toBe('0');
  });

  it('offers a path back from no matches, unsupported requests and non-English input', () => {
    const list = [listing('a')];
    expect(searchEventChat(list, ['What is the weather?'], now).reply).toContain('No matches');
    expect(ids(list, 'Book me a ticket for the AI event')).toEqual([]);
    expect(ids(list, 'Meetups near me')).toEqual([]);
    expect(ids(list, 'Workshops near me', 'Indiranagar')).toEqual([]);
    expect(ids(list, 'Show more')).toEqual([]);
    expect(ids(list, 'Not online')).toEqual([]);
    const nonEnglish = searchEventChat(list, ['ಕಾರ್ಯಕ್ರಮಗಳು'], now);
    expect(nonEnglish.events).toEqual([]);
    expect(nonEnglish.reply).toContain('English');
    expect(ids(list, 'paid', 'Start over')).toEqual(['a']);
    expect(searchEventChat([], ['show events'], now).events).toEqual([]);
  });
});
