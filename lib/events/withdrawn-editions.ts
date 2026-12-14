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
