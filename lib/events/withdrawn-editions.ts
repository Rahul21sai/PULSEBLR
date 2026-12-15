// CS2AI lists the symposium on Dec 16 at 13:00 EST (18:00 UTC).
// https://www.cs2ai.org/ and https://events.zoom.us/e/view/arLYT82TQ12fEgrge-eJtw/purchase
// Hide only the conflicting timestamp in discovery. Keep the original documents
// accessible to people who already saved them, and allow future schedule changes.
export const supersededMeetupTime = {
  source: 'meetup',
  sourceUrl: /^https?:\/\/(?:www\.)?meetup\.com\/bangalore-cyber-security-for-control-systems\/events\/317707150\/?(?:[?#].*)?$/i,
  startDateTime: new Date('2026-12-17T18:00:00Z'),
};

// https://developersummit.com/ paused the 27–30 April 2027 edition.
// Include 26 April because the previous organizer JSON-LD started a day
// earlier. The same bounds apply to stored listings and incoming sightings.
export const withdrawnGids = {
  title: /\b(?:gids|great (?:indian|international) developer summit)\b/i,
  startDateTime: {
    $gte: new Date('2027-04-26T00:00:00+05:30'),
    $lt: new Date('2027-05-01T00:00:00+05:30'),
  },
};

export function cancelledGidsEdition(input: { title: string; city?: string; startDateTime?: Date }): boolean {
  if (!withdrawnGids.title.test(input.title)) return false;
  if (input.city && !/\b(?:bengaluru|bangalore|blr)\b/i.test(input.city)) return false;
  const start = input.startDateTime;
  if (!start || !Number.isFinite(+start)) return /\b2027\b/.test(input.title);
  const range = withdrawnGids.startDateTime;
  return start >= range.$gte && start < range.$lt;
}
