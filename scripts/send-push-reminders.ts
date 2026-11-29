#!/usr/bin/env tsx
/**
 * Send the day's saved-event reminders as WEB PUSH notifications.
 *
 * Usage:
 *   npx tsx scripts/send-push-reminders.ts            # send
 *   npx tsx scripts/send-push-reminders.ts --dry      # decide and report, write nothing, send nothing
 *   npx tsx scripts/send-push-reminders.ts --only=me@example.com
 *   npx tsx scripts/send-push-reminders.ts --lead=24 --max-per-day=1 --max-per-run=1
 *   npx tsx scripts/send-push-reminders.ts --retry-failed
 *   npx tsx scripts/send-push-reminders.ts --no-followups       # reminders only
 *   npx tsx scripts/send-push-reminders.ts --max-nudges=1        # follow-up nudges per account per run
 *
 * TWO PASSES, ONE PROCESS. First the saved-event reminders; then the MORNING-AFTER FOLLOW-UP NUDGE
 * (`lib/notifications/followup-nudge.ts`): "You met 4 people at GIDS. Draft follow-ups?" for an event
 * that ended yesterday with people still to follow up. A second pass here rather than a second
 * workflow, because it needs exactly the same four secrets, the same preflight and the same 09:00 IST
 * slot, and because the two share one daily budget per phone (`PUSH_CHANNEL_KINDS`) — running the
 * reminders first in the same process is what lets them spend it first. A failure or crash in one
 * pass does not stop the other; either failing exits 1.
 *
 * `--max-per-day` is the shared phone budget and applies to both passes; `--max-per-run` and `--lead`
 * are the reminder pass's; `--max-nudges` is the follow-up pass's. `--only`, `--dry` and
 * `--retry-failed` apply to both.
 *
 * THIS IS A SIBLING OF `send-reminders.ts`, NOT A REPLACEMENT. The two channels write `ReminderLog`
 * rows under different `kind` values, so running both on the same morning is correct: neither
 * suppresses the other's at-most-once row, and — since the daily-cap query is scoped by kind — neither
 * spends the other's frequency budget. That scoping was missing until this feature landed and is the
 * one thing to re-check if a channel ever reports `daily-cap` with an empty log.
 *
 * IDEMPOTENT AND SAFE TO RE-RUN. Every event already notified carries a row, and a second run finds
 * it and sends nothing. The guard is a unique index, not a check in this file.
 *
 * IT EXITS 0 WHEN IT IS NOT CONFIGURED, following `send-digest.ts` and `send-reminders.ts` for the
 * reason recorded there: a hard failure turns the scheduled Action red every single morning, and a
 * cron that cries wolf daily gets muted — after which real breakage goes unnoticed. A genuine send
 * failure DOES exit 1.
 */

import './load-env'; // MUST be first — populates process.env from .env.local
import { sendPushReminders, type SendPushRemindersReport } from '../lib/notifications/push';
import {
  sendFollowUpNudges,
  type SendFollowUpNudgesReport,
} from '../lib/notifications/followup-nudge';
import { reminderOutcomeLines } from '../lib/notifications/reminder-run-summary';

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function value(name: string): string | undefined {
  const hit = process.argv.find(arg => arg.startsWith(`--${name}=`));
  return hit?.split('=').slice(1).join('=') || undefined;
}

function numeric(name: string): number | undefined {
  const raw = value(name);
  if (raw === undefined) return undefined;
  const parsed = Number(raw);
  // A typo must not silently become a different policy: `--lead=twelve` would parse to NaN and every
  // event would fall outside the window, reported as "nothing due".
  if (!Number.isFinite(parsed) || parsed <= 0) {
    console.error(`❌ --${name} must be a positive number`);
    process.exit(2);
  }
  return parsed;
}

function summarise(report: SendPushRemindersReport): void {
  console.log('');
  console.log(`accounts with a subscription   ${report.usersWithSubscriptions}`);
  // This is the count at load time, before any 410 pruning.
  console.log(`devices considered             ${report.subscriptions}`);
  console.log(`notifications sent             ${report.notificationsSent}`);
  console.log(`notifications failed           ${report.notificationsFailed}`);
  console.log(`endpoints pruned (404/410)     ${report.endpointsPruned}`);

  if (report.perUser.length > 0) {
    console.log('Outcomes:');
    for (const line of reminderOutcomeLines(report.perUser)) console.log(line);
  }

  /*
   * The state that looks like a bug and is not. Consent for push is the EXISTENCE of a
   * `PushSubscription` row — a click plus an OS permission grant — so before anybody has visited
   * Settings and turned notifications on, there is nothing to send and nothing is wrong. Say so
   * plainly, or the first person to run this concludes the sender is broken.
   */
  if (report.usersWithSubscriptions === 0) {
    console.log('');
    console.log(
      'ℹ️  No account has a push subscription yet, so there is nobody to notify. That is not a ' +
        'misconfiguration: for push, consent IS the subscription row, which only exists after ' +
        'somebody opens Settings, taps the notifications toggle and grants the browser permission. ' +
        '`preferences.remindersEnabled` deliberately has no bearing on this channel — see the header ' +
        'of lib/notifications/reminder-policy.ts.'
    );
  }
}

/**
 * The follow-up pass's report. Its labels deliberately do NOT begin "accounts with a subscription":
 * the workflow preflight reads the FIRST line with that label to count subscribers, and a second
 * matching line would be a second number for one question.
 */
function summariseNudges(report: SendFollowUpNudgesReport): void {
  console.log('');
  console.log('── Morning-after follow-up nudges ──');
  console.log(`follow-up accounts considered  ${report.usersWithSubscriptions}`);
  console.log(`follow-up opted out            ${report.optedOut}`);
  console.log(`follow-up nudges sent          ${report.notificationsSent}`);
  console.log(`follow-up nudges failed        ${report.notificationsFailed}`);
  console.log(`follow-up endpoints pruned     ${report.endpointsPruned}`);

  if (report.perUser.length > 0) {
    console.log('Follow-up outcomes:');
    for (const line of reminderOutcomeLines(report.perUser)) console.log(line);
  }
}

async function main() {
  const dryRun = flag('dry') || flag('dry-run');

  console.log('='.repeat(62));
  console.log(
    `PulseBLR Push Reminders${dryRun ? ' — DRY RUN, nothing will be written or sent' : ''}`
  );
  console.log('='.repeat(62));

  /*
   * The follow-up pass, run after the reminder pass has reported. Its own try, so a crash in one pass
   * is reported without hiding the other's result. Returns the number of failed notifications, or -1
   * for a crash.
   */
  async function followUpPass(): Promise<number> {
    if (flag('no-followups')) return 0;
    try {
      const nudges = await sendFollowUpNudges({
        dryRun,
        maxPushesPerDay: numeric('max-per-day'),
        maxNudgesPerRun: numeric('max-nudges'),
        retryFailed: flag('retry-failed'),
        onlyEmail: value('only'),
      });
      summariseNudges(nudges);
      return nudges.notificationsFailed;
    } catch {
      console.error('');
      console.error('❌ Fatal error sending follow-up nudges. Check restricted operational logs.');
      return -1;
    }
  }

  try {
    const report = await sendPushReminders({
      dryRun,
      leadHours: numeric('lead'),
      maxPushesPerDay: numeric('max-per-day'),
      maxEventsPerRun: numeric('max-per-run'),
      retryFailed: flag('retry-failed'),
      onlyEmail: value('only'),
    });

    if (report.notConfigured.length > 0) {
      // Skip, not fail. See the header.
      console.log('');
      console.log(
        `ℹ️  Push is not configured (${report.notConfigured.join(', ')} unset) — skipping, nothing sent.`
      );
      console.log('   Mint a key pair with: npx tsx scripts/generate-vapid-keys.ts');
      console.log(
        '   VAPID_SUBJECT is required by RFC 8292 and is not decorative: Mozilla rejects a JWT with ' +
          'no `sub` claim, so without it Firefox users silently get nothing while Chrome works.'
      );
      process.exit(0);
    }

    summarise(report);

    const nudgeFailures = await followUpPass();

    if (report.notificationsFailed > 0 || nudgeFailures !== 0) {
      const failed = report.notificationsFailed + Math.max(0, nudgeFailures);
      console.log('');
      console.log(
        (failed > 0
          ? `❌ ${failed} notification(s) failed${nudgeFailures < 0 ? ', and the follow-up pass crashed (above)' : ''}. Their ReminderLog rows are marked 'failed' `
          : "❌ The follow-up pass crashed (above). Any row it claimed stays 'pending' ") +
          'and is NOT retried automatically — a failure reported by this side does not ' +
          'prove the message was undelivered, and re-sending on a false negative is the duplicate ' +
          'this design refuses (and the fastest way to have a notification permission revoked). Run ' +
          'with --retry-failed once you have decided.'
      );
      process.exit(1);
    }

    console.log('');
    console.log(dryRun ? '✅ Dry run complete.' : '✅ Push reminder run complete.');
    process.exit(0);
  } catch {
    console.error('');
    console.error('❌ Fatal error sending push reminders. Check restricted operational logs.');
    // The reminder pass crashed; the follow-up pass is independent and still gets its morning.
    await followUpPass();
    process.exit(1);
  }
}

main();
