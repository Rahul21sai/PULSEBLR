import mongoose from 'mongoose';
import { dayKeyIST, dayKeyOffsetIST, IST } from '@/lib/format';
import { errorLogLine } from '@/lib/http/errors';
import User from '@/lib/models/User';
import TrackerEntry from '@/lib/models/TrackerEntry';

function dailyLoads() {
  return mongoose.connection.collection<{ _id: string; loads: number }>('guestpreviewdays');
}

// Each server instance combines concurrent reads into one atomic increment per IST day.
// Requests await the flush so a serverless instance can freeze immediately afterwards.
const batches = new Map<string, { count: number; done: Promise<void> }>();

export async function countGuestPreviewLoad() {
  const day = dayKeyIST(new Date());
  const current = batches.get(day);
  if (current) {
    current.count++;
    return current.done;
  }
  const batch = { count: 1, done: Promise.resolve() };
  batches.set(day, batch);
  batch.done = new Promise<void>(resolve => setTimeout(resolve, 40)).then(async () => {
    batches.delete(day);
    try {
      await dailyLoads().updateOne(
        { _id: day },
        { $inc: { loads: batch.count } },
        { upsert: true, timeoutMS: 1000 },
      );
    } catch (error) {
      // A measurement failure must never prevent someone from seeing the featured events.
      console.error('Guest preview counter failed:', errorLogLine(error));
    }
  });
  return batch.done;
}

export interface PreviewEngagement {
  loads: number;
  signups: number;
  saved: number;
  eligible: number;
  returned: number;
}

export async function previewEngagement(days: number, now = new Date()): Promise<PreviewEngagement> {
  const startDay = dayKeyOffsetIST(1 - days, now);
  const start = new Date(`${startDay}T00:00:00+05:30`);
  const signupAge = { $dateDiff: { startDate: '$previewSignupAt', endDate: now, unit: 'day', timezone: IST } };
  const [loads, cohorts] = await Promise.all([
    dailyLoads().aggregate<{ total: number }>([
      { $match: { _id: { $gte: startDay, $lte: dayKeyIST(now) } } },
      { $group: { _id: null, total: { $sum: '$loads' } } },
    ]).toArray(),
    User.aggregate<Omit<PreviewEngagement, 'loads'>>([
      { $match: { previewSignupAt: { $gte: start, $lte: now } } },
      {
        $lookup: {
          from: TrackerEntry.collection.name,
          localField: 'googleId',
          foreignField: 'userId',
          let: { signup: '$previewSignupAt' },
          pipeline: [
            { $match: {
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
  ]);
  const cohort = cohorts[0];
  return {
    loads: loads[0]?.total ?? 0,
    signups: cohort?.signups ?? 0,
    saved: cohort?.saved ?? 0,
    eligible: cohort?.eligible ?? 0,
    returned: cohort?.returned ?? 0,
  };
}
