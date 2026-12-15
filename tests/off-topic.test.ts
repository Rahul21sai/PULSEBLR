import { describe, expect, it } from 'vitest';
import sift from 'sift';
import { offTopicReason, offTopicScrapedListing } from '../lib/events/off-topic';
import { keywordTagging } from '../lib/llm/tagger';

describe('the fallback needs evidence about the session', () => {
  it.each([
    ['Apartment social', 'Security deposit required. Bring your driving license.'],
    ['Banquet', 'This event follows our data policy.\nSponsored by AWS, a cloud provider.'],
    ['Warehouse sale', 'Security guards at the entrance.'],
    ['Chess night', 'More details at https://cloud.example.org/tech/ai'],
  ])('ignores unrelated tags, footer copy and URLs for %s', (title, description) => {
    expect(keywordTagging({ title, description, hints: ['AI', 'Cloud'] }).isTechEvent).toBe(false);
  });

  it('keeps the programme while removing incidental categories', () => {
    const result = keywordTagging({ title: 'Running Kubernetes', description: 'Reading pod logs with the user group.' });
    expect(result.isTechEvent).toBe(true);
    expect(result.categories).toEqual(['Cloud/DevOps', 'Meetup']);
  });
});

describe('Eventbrite offers and technical programmes', () => {
  const suppressed = sift(offTopicScrapedListing as unknown as Parameters<typeof sift>[0]);

  it.each([
    ['Best Software Testing Coaching Center Electronic City', 'Professional testing tuition center offering manual & automation training'],
    ['AWS with AI assistance', 'Join AWS with AI Certification & Training in Electronic City.'],
    ['Artificial Intelligence Certification and Training in Electronic City', 'Looking for Artificial Intelligence Certification and Training in Bengaluru?'],
    ['Dubai Education Fair', 'Meet universities and compare scholarships.'],
    ['Dubai Property Expo in Bangalore', 'Find your dream property near the tech park.'],
    ['International Real Estate & Immigration Show', 'Residency & citizenship by investment options'],
    ['National conclave and expo 2027', 'Real estate business professionals expand their network.'],
  ])('filters %s during ingestion and on public reads', (title, description) => {
    expect(offTopicReason({ title, description })).toBeDefined();
    expect(keywordTagging({ title, description, hints: ['AI'] }).isTechEvent).toBe(false);
    expect(suppressed({ source: 'eventbrite', title, description })).toBe(true);
    expect(suppressed({ source: 'manual', title, description })).toBe(false);
  });

  it.each([
    ['AWS certification study group', 'Join the local AWS user group for a hands-on training demo.'],
    ['DevOps automation demo', 'How we automated deployments for a coaching centre.'],
    ['Engineering an education fair platform', 'Building a scalable search API for the programme.'],
    ['AI for the property expo', 'A technical demo of geospatial indexing.'],
  ])('preserves the technical session %s', (title, description) => {
    expect(offTopicReason({ title, description })).toBeUndefined();
    expect(suppressed({ source: 'eventbrite', title, description })).toBe(false);
  });
});

describe('off-topic content in the tech feed', () => {
  it.each([
    ['business-networking', 'Pitch Days: Edition #3', 'Investors and AI founders networking'],
    ['business-networking', 'Reality Check: Pitch Your Idea to 10 Real People', 'Product validation with AI Garage'],
    ['business-networking', 'Build Your Personal Brand with AI', 'Grow your social audience'],
    ['business-networking', 'Founders Day', 'A day of pitching, networking and funding opportunities.'],
    ['business-networking', 'Global Virtual Job & Networking Event for Researchers', 'Grow your academic network.'],
    ['course-promotion', 'NUS Master of Technology (MTech): Preview, Entrance Test & Interview', 'Software engineering programmes'],
    ['course-promotion', 'Python for beginners', 'New batch with placement assistance.'],
    ['business-networking', 'Bangalore: Home-grown Businesses', 'Join our meetup. We connect passionate entrepreneurs.'],
    ['travel-package', 'Vietnam - Christmas Holidays', '**Date:** 19th-25th Dec\nDay 0, Friday\nMidnight flight from Delhi'],
    ['social-game', '🎲 Randoms Bingo + Find Your Tribe', '## Details\nThis is a **cross-group Bingo event**.'],
    ['social-game', 'BoardGaming Sunday', 'Join us to play and meet new people.'],
    ['performance', 'ALFAAZ | UNFILTERED', 'An evening where talent takes the stage! Dance, stand-up comedy and expressive poetry.'],
    ['performance', 'Indiranagar open mic', 'Poetry and comedy.'],
    ['course-promotion', 'Leadership and Facilitation roles - Scrum Master and Product owner',
      'Free session: SCRUM MASTER INTERVIEW TIPS & Scrum Master Resume'],
    ['course-promotion', 'Scrum Master product Owner Webinar! Unique interview questions',
      'Scrum Master/Agile PM/PO Interview Questions + Tips & Career Paths'],
    ['course-promotion', 'Free Gen AI & Agentic AI Demo at eMexo', 'Join us for a free Gen AI & Agentic AI Demo Class.'],
    ['course-promotion', 'Free DevOps Demo Class in Electronic City Bangalore', 'Explore tools, curriculum & career.'],
    ['course-promotion', 'Free AI Training Demo in Electronic City with Placement', 'Attend a free AI course demo.'],
  ])('vetoes %s despite a tech tag on %s', (reason, title, description) => {
    const input = { title, description, hints: ['AI'] };
    expect(offTopicReason(input)).toBe(reason);
    expect(keywordTagging(input).isTechEvent).toBe(false);
  });

  it.each([
    ['How a Scrum Master runs a DevOps retrospective', 'A Kubernetes user group shares its incident review practices.'],
    ['Hardware founders building an IoT prototype', 'Pitch your prototype to the panel.'],
    ['Data engineering at university', 'A technical talk on designing an admissions database.'],
    ['AI developer showcase', 'Batch inference and workload placement on GPUs.'],
    ['Developer founders building for small businesses', 'Entrepreneurs building open source point of sale software.'],
    ['All Agents Festive: Christmas party for AI People', 'Join the fun.'],
    ['The Builders’ Day Out', 'AWS User Group meetup with bingo night and live performances.'],
    ['Open mic for developers', 'Share lightning talks on DevOps.'],
    ['Game Jam: Build a Bingo game', 'Play your prototype!'],
    ['AI for holiday trips', 'Build a travel itinerary using LLMs.'],
    ['Bengaluru Kubernetes Meetup', 'Day 1 includes a hotel check-in.'],
    ['A crash course in TypeScript', 'Live demo at the meetup. Limited seats left.'],
    ['Distributed model training demo', 'Explore machine learning with PyTorch on GPU clusters.'],
  ])('preserves %s', (title, description) => {
    expect(offTopicReason({ title, description })).toBeUndefined();
    expect(keywordTagging({ title, description }).isTechEvent).toBe(true);
  });
});
