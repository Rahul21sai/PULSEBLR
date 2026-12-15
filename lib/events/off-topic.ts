export type OffTopicReason = 'travel-package' | 'social-game' | 'performance' | 'course-promotion' | 'business-networking';

// Anchored to named sales formats. Bare “pitch”, “networking”, “GTM” and
// “MLM” also occur in audio, systems, Google Tag Manager and model-training talks.
const BUSINESS_GATHERING_TITLE_RE =
  /\b(referral circle|business referral|business networking|network marketing|mlm (?:success|sales|opportunity)|go[-\s]?to[-\s]?market|gtm (?:buildathon|sales|strategy|engineering 101)|employer ticket|recruiter ticket|pitch (?:circuit|nights?|days?|your idea to \d+ (?:real )?people)|build (?:your |a )?personal brand(?:ing)?(?: with| using) ai|sales (?:kickoff|summit))\b/i;

export function looksLikeBusinessGathering(title: string | null | undefined): boolean {
  return !!title && BUSINESS_GATHERING_TITLE_RE.test(title);
}

// Match explicit admissions and sales programmes by title even for older listings.
// Exclude manual records at query time so private plans and community submissions
// remain in their owner's control.
const ADMISSIONS_TITLE_RE = /\b(?:m\.?tech|mba|b\.?tech|degree|masters?|university|college)\b.{0,110}\b(?:admissions? (?:fair|open|drive)|entrance (?:test|exam))\b/i;
const BATCH = /\b(?:new|next|weekend|weekday|online|offline) batch(?:es)?\b/i;
const PLACEMENT = /\b(?:placement (?:assistance|support|guarantee)|job guarantee|guaranteed placement|100% placements?)\b/i;
// Require a matching role and explicit job-preparation copy. A talk about
// conducting engineering interviews or a Scrum retrospective is still eligible.
const SCRUM_COACHING = {
  title: /\bscrum master\b/i,
  description: /\b(?:scrum master interview tips|scrum master resume|interview questions.{0,55}career paths|how can i crack scrum)\b/i,
};
// Eventbrite also lists tuition centres, admissions fairs and property sales.
// Match the offer in the copy as well as the title. Engineering demos and
// technical talks about these industries still belong in discovery.
const COURSE_PROMOTIONS = [
  SCRUM_COACHING,
  { title: /\b(?:coaching|tuition) cent(?:er|re)\b/i,
    description: /\b(?:tuition cent(?:er|re) offering|find the best .{0,45}coaching cent(?:er|re)|admissions? open)\b/i },
  { title: /\b(?:certification|training|aws|artificial intelligence|ai)\b/i,
    description: /\b(?:join|looking for|enrol(?:l)? in|register for)\s+[^.!?\n]{1,70}\bcertification (?:and|&) training in\b/i },
  { title: /\beducation fair\b/i,
    description: /\b(?:study abroad|admissions?|meet (?:the )?universit(?:y|ies)|scholarships?)\b/i },
];
const NON_ENGINEERING_PROGRAMMES = [
  { title: /^founders[’']? day\b/i, description: /\bpitching,? networking\b/i },
  { title: /\bhealth year[- ]end meetup\b/i, description: /\bventure fund\b/i },
  { title: /\bjob (?:&|and) networking event for researchers\b/i, description: /\bacademic network\b/i },
  { title: /\b(?:property expo|real estate (?:& immigration )?show|conclave and expo)\b/i,
    description: /\b(?:dream property|citizenship by investment|real estate business professionals)\b/i },
];

export const offTopicScrapedListing = {
  // Event creation always forces 'manual'. Public searches never need an owner predicate.
  source: { $exists: true, $ne: 'manual' },
  $or: [{ title: BUSINESS_GATHERING_TITLE_RE }, { title: ADMISSIONS_TITLE_RE }, ...COURSE_PROMOTIONS, ...NON_ENGINEERING_PROGRAMMES],
};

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

  if (looksLikeBusinessGathering(title) ||
      NON_ENGINEERING_PROGRAMMES.some(rule => rule.title.test(title) && rule.description.test(lead))) {
    return 'business-networking';
  }
  if (COURSE_PROMOTIONS.some(rule => rule.title.test(title) && rule.description.test(lead)) ||
      ADMISSIONS_TITLE_RE.test(title) || (BATCH.test(intro) && PLACEMENT.test(intro))) {
    return 'course-promotion';
  }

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
