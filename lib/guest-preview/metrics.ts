import mongoose from 'mongoose';
import { dayKeyIST, dayKeyOffsetIST, IST } from '@/lib/format';
import { errorLogLine } from '@/lib/http/errors';
import User from '@/lib/models/User';
import TrackerEntry from '@/lib/models/TrackerEntry';
import type { DiscoveryActivity } from './discovery';

type Metric = 'loads' | DiscoveryActivity;
type DailyCounts = Record<Metric, number>;

function dailyLoads() {
  return mongoose.connection.collection<{ _id: string } & Partial<DailyCounts>>('guestpreviewdays');
}

// Each server instance combines concurrent reads into one atomic increment per IST day.
// Requests await the flush so a serverless instance can freeze immediately afterwards.
const batches = new Map<string, { counts: Partial<DailyCounts>; done: Promise<void> }>();

export function countGuestPreviewLoad() {
  return countDiscoveryMetric('loads');
}

export async function countDiscoveryMetric(metric: Metric) {
  const day = dayKeyIST(new Date());
  const current = batches.get(day);
  if (current) {
    current.counts[metric] = (current.counts[metric] ?? 0) + 1;
    return current.done;
  }
  const counts: Partial<DailyCounts> = { [metric]: 1 };
  const batch = { counts, done: Promise.resolve() };
  batches.set(day, batch);
  batch.done = new Promise<void>(resolve => setTimeout(resolve, 40)).then(async () => {
    batches.delete(day);
    try {
      await dailyLoads().updateOne(
        { _id: day },
        { $inc: batch.counts },
        { upsert: true, timeoutMS: 1000 },
      );
    } catch (error) {
      // A measurement failure must never prevent someone from seeing the featured events.
      console.error('Guest preview counter failed:', errorLogLine(error));
    }
  });
  return batch.done;
}

interface PreviewCohort {
  signups: number;
  saved: number;
  eligible: number;
  returned: number;
}

interface CardAdoption {
  newAccounts: number;
  newWithCard: number;
  published: number;
}

export type PreviewEngagement = DailyCounts & PreviewCohort & CardAdoption;

export async function previewEngagement(days: number, now = new Date()): Promise<PreviewEngagement> {
  const startDay = dayKeyOffsetIST(1 - days, now);
  const start = new Date(`${startDay}T00:00:00+05:30`);
  const signupAge = { $dateDiff: { startDate: '$previewSignupAt', endDate: now, unit: 'day', timezone: IST } };
  const newAccount = { $and: [{ $gte: ['$createdAt', start] }, { $lte: ['$createdAt', now] }] };
  // A draft can already have a token. Count only links their owners still publish.
  const published = { $and: [{ $eq: ['$card.enabled', true] }, { $gt: ['$card.token', ''] }] };
  const [activity, cohorts, cards] = await Promise.all([
    dailyLoads().aggregate<DailyCounts>([
      { $match: { _id: { $gte: startDay, $lte: dayKeyIST(now) } } },
      { $group: {
        _id: null,
        loads: { $sum: '$loads' },
        directoryViews: { $sum: '$directoryViews' },
        registrationClicks: { $sum: '$registrationClicks' },
      } },
    ]).toArray(),
    User.aggregate<PreviewCohort>([
      { $match: { previewSignupAt: { $gte: start, $lte: now } } },
      {
        $lookup: {
          from: TrackerEntry.collection.name,
          localField: 'googleId',
          foreignField: 'userId',
          let: { signup: '$previewSignupAt' },
          pipeline: [
            { $match: {
              bookmarked: { $ne: false },
              $expr: { $and: [{ $gte: ['$createdAt', '$$signup'] }, { $lte: ['$createdAt', now] }] },
            } },
            { $project: {
              day: { $dateDiff: { startDate: '$$signup', endDate: '$createdAt', unit: 'day', timezone: IST } },
            } },
            { $group: {
              _id: null,
              laterSave: { $max: { $and: [{ $gte: ['$day', 1] }, { $lte: ['$day', 7] }] } },
            } },
          ],
          as: 'saves',
        },
      },
      { $set: {
        eligible: { $gt: [signupAge, 7] },
        laterSave: { $eq: [{ $first: '$saves.laterSave' }, true] },
      } },
      {
        $group: {
          _id: null,
          signups: { $sum: 1 },
          saved: { $sum: { $size: '$saves' } },
          eligible: { $sum: { $cond: ['$eligible', 1, 0] } },
          returned: { $sum: { $cond: [{ $and: ['$eligible', '$laterSave'] }, 1, 0] } },
        },
      },
    ]),
    User.aggregate<CardAdoption>([
      { $match: { $or: [{ createdAt: { $gte: start, $lte: now } }, { 'card.enabled': true }] } },
      { $group: {
        _id: null,
        newAccounts: { $sum: { $cond: [newAccount, 1, 0] } },
        newWithCard: { $sum: { $cond: [{ $and: [newAccount, published] }, 1, 0] } },
        published: { $sum: { $cond: [published, 1, 0] } },
      } },
    ]),
  ]);
  const cohort = cohorts[0];
  return {
    loads: activity[0]?.loads ?? 0,
    directoryViews: activity[0]?.directoryViews ?? 0,
    registrationClicks: activity[0]?.registrationClicks ?? 0,
    newAccounts: cards[0]?.newAccounts ?? 0,
    newWithCard: cards[0]?.newWithCard ?? 0,
    published: cards[0]?.published ?? 0,
    signups: cohort?.signups ?? 0,
    saved: cohort?.saved ?? 0,
    eligible: cohort?.eligible ?? 0,
    returned: cohort?.returned ?? 0,
  };
}
