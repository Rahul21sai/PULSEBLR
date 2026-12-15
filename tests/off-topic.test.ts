import { describe, expect, it } from 'vitest';
import { offTopicReason } from '../lib/events/off-topic';
import { keywordTagging } from '../lib/llm/tagger';

describe('off-topic content in the tech feed', () => {
  it.each([
    ['business-networking', 'Bangalore: Home-grown Businesses', 'Join our meetup. We connect passionate entrepreneurs.'],
    ['travel-package', 'Vietnam - Christmas Holidays', '**Date:** 19th-25th Dec\nDay 0, Friday\nMidnight flight from Delhi'],
    ['social-game', '🎲 Randoms Bingo + Find Your Tribe', '## Details\nThis is a **cross-group Bingo event**.'],
    ['social-game', 'BoardGaming Sunday', 'Join us to play and meet new people.'],
    ['performance', 'ALFAAZ | UNFILTERED', 'An evening where talent takes the stage! Dance, stand-up comedy and expressive poetry.'],
    ['performance', 'Indiranagar open mic', 'Poetry and comedy.'],
    ['course-promotion', 'Free Gen AI & Agentic AI Demo at eMexo', 'Join us for a free Gen AI & Agentic AI Demo Class.'],
    ['course-promotion', 'Free DevOps Demo Class in Electronic City Bangalore', 'Explore tools, curriculum & career.'],
    ['course-promotion', 'Free AI Training Demo in Electronic City with Placement', 'Attend a free AI course demo.'],
  ])('vetoes %s despite a tech tag on %s', (reason, title, description) => {
    const input = { title, description, hints: ['AI'] };
    expect(offTopicReason(input)).toBe(reason);
    expect(keywordTagging(input).isTechEvent).toBe(false);
  });

  it.each([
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
