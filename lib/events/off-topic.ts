export type OffTopicReason = 'travel-package' | 'social-game' | 'performance' | 'course-promotion' | 'business-networking';

// Keep these narrower than the advert tier. Limited seats, a demo or a crash
// course alone are common at real engineering meetups.
const COURSE_OFFER = /\b(?:(?:demo|trial) (?:class|lesson|lecture)|course demo|(?:course|training) with (?:job )?placement|placement (?:assistance|guarantee)|job guarantee|new batch|admissions? open)\b/i;
const TECH_PROGRAMME = /\b(?:hackathon|buildathon|engineers?|engineering|developers?|coding|game ?dev(?:elopment)?|game jam|open source|technical talks?|user group|tech meetup|lightning talks?)\b/i;

/** A veto, never a positive signal. Ignore source tags and sponsor/footer copy. */
export function offTopicReason(input: {
  title: string;
  description?: string | null;
}): OffTopicReason | undefined {
  const title = input.title.normalize('NFKC').replace(/\s+/g, ' ');
  const lead = (input.description ?? '').slice(0, 800).normalize('NFKC').replace(/[*_\s]+/g, ' ');
  const intro = title + ' ' + lead;

  if (/\b(?:demo|trial|training|course|coaching|placement)\b/i.test(title) && COURSE_OFFER.test(intro)) {
    return 'course-promotion';
  }

  // Games and entertainment can be side activities at practitioner meetups.
  if (TECH_PROGRAMME.test(intro) || /\b(?:AI|ML|DevOps|AWS|Kubernetes|software|programming)\b/i.test(title)) {
    return undefined;
  }

  if (/\b(?:home[- ]?grown|local|small) businesses\b/i.test(title) &&
      /\b(?:entrepreneurs?|entrepreneurial|business networking|business owners?)\b/i.test(lead)) {
    return 'business-networking';
  }

  if (/\b(?:holidays?|vacations?|trips?|treks?|backpacking|tour packages?)\b/i.test(title) &&
      /\b(?:day [01]\b|flights? (?:from|to)|hotel check[- ]?in|sightseeing|itinerary)\b/i.test(intro)) {
    return 'travel-package';
  }

  if (/\b(?:bingo|tambola|board[- ]?gam(?:es?|ing)|poker)\b/i.test(title) &&
      /\b(?:night|play|social|prizes?|cross[- ]group|find your tribe|meet new people|fun)\b/i.test(intro)) {
    return 'social-game';
  }

  if (/\b(?:stand[- ]?up comedy|open[- ]mic|music festival|(?:karaoke|dj|comedy) night|improv show)\b/i.test(title) ||
      (/\b(?:talent takes the stage|live performances?|evening of entertainment|dance performances?)\b/i.test(lead) &&
       /\b(?:singing|poetry|stand[- ]?up comedy|karaoke)\b/i.test(lead))) {
    return 'performance';
  }
}
