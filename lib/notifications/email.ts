import { Resend } from 'resend';
import { gmailAppPassword, gmailTransport } from './gmail';

/*
 * `./digest` IS IMPORTED LAZILY, INSIDE `sendDailyDigestEmail`. It used to be a static import and
 * that has to change, because `digest.ts` now imports `sendDigestEmail` from this file — so a static
 * import here closes a cycle (`digest → email → digest`).
 *
 * The cycle would in fact work: nothing is read at module scope on either side, function
 * declarations hoist, and by the time any of it is called both modules are fully evaluated. It is
 * still not worth leaving, for two reasons. A cycle that is safe only because of what the top level
 * happens not to do today breaks the first time somebody adds a module-scope `const` derived from
 * the other side, and the failure is an `undefined` function inside a 2:30 AM cron job. And the edge
 * being removed is the wrong direction anyway: this is the TRANSPORT layer, and it had no business
 * knowing how to generate digest content. `sendNotificationEmail` and `sendReminderEmail` below both
 * take their content as parameters, which is the shape all of this should have had.
 */

// Lazily construct the Resend client. The constructor throws "Missing API key"
// when RESEND_API_KEY is unset — instantiating at module load would crash the
// production build's page-data collection for any route that imports this file.
// RESEND_API_KEY is optional by design (email degrades gracefully), so defer
// construction until a send actually happens (guarded by the key checks below).
let resendClient: Resend | null = null;
function getResend(): Resend {
  if (!resendClient) {
    resendClient = new Resend(process.env.RESEND_API_KEY);
  }
  return resendClient;
}

/** Validate a single bare address before passing any stored value to a mail parser. */
function mailboxDomain(mailbox: string): string | null {
  const match = /^([a-z0-9_+!#$%&'*=?^{}|~.-]+)@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/i.exec(mailbox);
  if (!match || /^\.|\.$|\.\./.test(match[1]) || match[2].split('.').some(
    label => label.length > 63 || label.startsWith('-') || label.endsWith('-')
  )) return null;
  return match[2].toLowerCase();
}

/** Subject-only accounts have a reserved .invalid address until they own a mailbox. */
export function isMailRecipient(email: string | null | undefined): email is string {
  const domain = email && mailboxDomain(email);
  return Boolean(domain && !domain.endsWith('.invalid'));
}

/** One bare mailbox or display-name mailbox. Only fixed messages may go into public Actions logs. */
export function subscriberMailSender(from: string | null | undefined) {
  const value = from?.trim();
  if (!value) return { issue: 'Set EMAIL_FROM to your Gmail address or a mailbox on a Resend-verified domain.' };
  const mailbox = /^[^<>\r\n@,;]*<([^<>]+)>$/.exec(value)?.[1] ?? value;
  const domain = mailboxDomain(mailbox);
  if (!domain) {
    return { issue: 'Use one sender address in EMAIL_FROM, optionally with a display name. Remove enclosing quotes.' };
  }
  if (domain === 'googlemail.com') {
    return { issue: 'Use the exact @gmail.com sender for Gmail SMTP or your own verified domain for Resend.' };
  }
  if (domain === 'resend.dev') {
    return {
      issue: 'The Resend test sender cannot deliver to subscribers. Configure a verified sender.',
      sandbox: mailbox.toLowerCase() === 'onboarding@resend.dev',
    };
  }
  return { domain, mailbox };
}

/** Select one provider before any DB read or claim. The sandbox is for explicit test deliveries only. */
export function missingMailSettings(onlyEmail?: string): string[] {
  const from = process.env.EMAIL_FROM?.trim();
  const sender = subscriberMailSender(from);
  if (sender.domain === 'gmail.com') {
    return gmailAppPassword(process.env.GMAIL_APP_PASSWORD) ? [] : ['GMAIL_APP_PASSWORD'];
  }
  const sandbox = onlyEmail && (!from || sender.sandbox);
  const missing: string[] = [];
  if (sender.issue && !sandbox) missing.push('EMAIL_FROM');
  if (!process.env.RESEND_API_KEY?.trim()) missing.push('RESEND_API_KEY');
  return missing;
}

export interface EmailConfig {
  to: string;
  /**
   * Whose tracker data the personal half of the digest is built from. Required,
   * because generateDailyDigest without a user id used to return EVERY user's
   * tracked events, contacts and private notes.
   */
  userId: string;
  from?: string;
}

/**
 * Send daily digest email
 */
export async function sendDailyDigestEmail(config: EmailConfig): Promise<ReminderSendResult & { empty?: boolean }> {
  if (!isMailRecipient(config.to)) return { ok: false, error: 'Invalid recipient' };
  // This is a one-off request from the signed-in admin. The scheduled job has
  // a separate subscription check and never receives this private report.
  if (missingMailSettings(config.to).length) return { ok: false, notConfigured: true };

  const { generateDailyDigest, formatDigestAsText, formatDigestAsHTML } = await import('./digest');
  const digest = await generateDailyDigest(config.userId);
  const hasContent =
    digest.newEvents.length > 0 ||
    digest.upcomingDeadlines.length > 0 ||
    digest.trackerUpdates.length > 0 ||
    digest.followUpReminders.length > 0 ||
    digest.unhealthySources.length > 0;
  if (!hasContent) return { ok: true, empty: true };

  return deliverMessage({
    adminPreview: true,
    to: config.to,
    subject: `PulseBLR Daily Digest · ${new Date().toLocaleDateString('en-IN', { month: 'short', day: 'numeric', timeZone: 'Asia/Kolkata' })}`,
    html: formatDigestAsHTML(digest),
    text: formatDigestAsText(digest),
  });
}

/**
 * Send custom notification email
 */
export async function sendNotificationEmail(
  config: EmailConfig,
  subject: string,
  html: string,
  text?: string
): Promise<boolean> {
  if (!process.env.RESEND_API_KEY) {
    console.warn('⚠️  RESEND_API_KEY not set, skipping email');
    return false;
  }

  try {
    const { data, error } = await getResend().emails.send({
      from: config.from || process.env.EMAIL_FROM || 'PulseBLR <onboarding@resend.dev>',
      to: config.to,
      subject,
      html,
      text: text || html.replace(/<[^>]*>/g, ''), // Strip HTML tags for text version
    });

    if (error) {
      console.error('❌ Email send error:', error);
      return false;
    }

    console.log('✅ Notification email sent:', data?.id);
    return true;
  } catch (error) {
    console.error('Failed to send notification:', error instanceof Error ? error.message : error);
    return false;
  }
}

/**
 * The outcome of one reminder send.
 *
 * Delivery also needs a provider identifier, which is why the list senders use a separate
 * function rather than a call to `sendNotificationEmail`. The reminder sender has to write the
 * provider's message id into `ReminderLog` — it is the only handle on a delivered message — and
 * it has to tell "Resend refused this" apart from "Resend is not configured", because those two
 * mean opposite things to the caller: one is a failure to record against a claimed row, the other
 * means no row should ever have been claimed.
 */
export interface ReminderSendResult {
  ok: boolean;
  /** Provider message identifier, when available. */
  id?: string;
  /** Set on failure. Safe to store; never shown to a user. */
  error?: string;
  /** No provider credentials were available. No delivery was attempted. */
  notConfigured?: boolean;
}

/**
 * Send one reminder email.
 *
 * TWO UNSUBSCRIBE MECHANISMS, both required, and they are not redundant:
 *
 *   · `List-Unsubscribe` + `List-Unsubscribe-Post` (RFC 8058) put the native "Unsubscribe"
 *     control in Gmail's and Apple Mail's own chrome. That is the one a reader annoyed enough to
 *     complain actually reaches for, and mailbox providers weigh its presence when deciding
 *     whether this domain is sending wanted mail. `One-Click` means the provider POSTs the URL
 *     itself, with no page load — which is why the route below accepts POST and reads its
 *     parameters from the QUERY STRING rather than the body.
 *   · the visible link in the footer, for every client that has neither.
 *
 * The brief's requirement is "an unsubscribe link in every email, working without a login", so
 * the visible link is the non-negotiable half; the headers are what make it work the way a
 * reader expects.
 */
export async function sendReminderEmail(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Absolute, and must resolve with no session. See `buildUnsubscribeUrl`. */
  unsubscribeUrl: string;
  from?: string;
}): Promise<ReminderSendResult> {
  return deliverMessage(input);
}

/**
 * Send one digest email.
 *
 * A NAME, NOT A NEW MECHANISM. It delegates to `deliverMessage` exactly as `sendReminderEmail` does,
 * because the two mailings need identical treatment at this layer (RFC 8058 headers, a message id to
 * record, and "not configured" told apart from "refused") and differ only in what generated the
 * body. A second copy of the Resend call would be a second place for the unsubscribe headers to be
 * forgotten, and a digest without them is the one that draws spam complaints — it is the recurring
 * mailing, sent to people who did not ask for it individually.
 *
 * The URL it is handed is scope-separated from the reminder one: see `buildDigestUnsubscribeUrl` in
 * `lib/notifications/digest-schedule.ts` for why one link must not turn off the other mailing.
 */
export async function sendDigestEmail(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Absolute, and must resolve with no session. See `buildDigestUnsubscribeUrl`. */
  unsubscribeUrl: string;
  idempotencyKey: string;
  from?: string;
}): Promise<ReminderSendResult> {
  return deliverMessage(input);
}

/** One manual delivery check. Never accepts a runtime recipient list or reads subscriptions. */
export async function sendDigestTest(message: { subject: string; html: string; text: string }) {
  const to = process.env.DIGEST_TEST_EMAIL?.trim();
  if (!isMailRecipient(to)) return { ok: false, error: 'Missing or invalid test address' };
  return deliverMessage({
    adminPreview: true,
    to,
    subject: '[Delivery test] ' + message.subject,
    html: message.html,
    text: message.text,
  });
}

/**
 * Explicit admin previews and delivery checks lack a subscription. Both scheduled callers
 * must supply a working unsubscribe URL. Their HTML formatter also adds a visible link.
 */
async function deliverMessage(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey?: string;
  from?: string;
} & ({ unsubscribeUrl: string } | { adminPreview: true })): Promise<ReminderSendResult> {
  if (!isMailRecipient(input.to)) return { ok: false, error: 'Invalid recipient' };
  const sender = subscriberMailSender(process.env.EMAIL_FROM);
  const headers = 'adminPreview' in input ? undefined : {
    'List-Unsubscribe': '<' + input.unsubscribeUrl + '>',
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
  if (sender.domain === 'gmail.com') {
    const pass = gmailAppPassword(process.env.GMAIL_APP_PASSWORD);
    if (!pass) return { ok: false, notConfigured: true, error: 'Configure GMAIL_APP_PASSWORD' };
    // A timeout may follow acceptance. Never fall back to a second provider or retry SMTP here.
    try {
      const transport = await gmailTransport(sender.mailbox, pass);
      try {
        const info = await transport.sendMail({
          from: { name: 'PulseBLR', address: sender.mailbox },
          to: { name: '', address: input.to },
          subject: input.subject, html: input.html, text: input.text, headers,
        });
        return info.accepted.length === 1 && !info.rejected.length
          ? { ok: true, id: info.messageId }
          : { ok: false, error: 'Gmail did not accept this recipient' };
      } finally {
        transport.close();
      }
    } catch {
      return { ok: false, error: 'Gmail SMTP delivery unconfirmed. Check Sent before retrying.' };
    }
  }
  if (!process.env.RESEND_API_KEY) {
    // Not an error. The caller checks this BEFORE claiming any ReminderLog row, so an
    // unconfigured environment must never look like a failed send.
    return { ok: false, notConfigured: true, error: 'RESEND_API_KEY is not set' };
  }

  try {
    const { data, error } = await getResend().emails.send({
      from: input.from || process.env.EMAIL_FROM?.trim() || 'PulseBLR <onboarding@resend.dev>',
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
      headers,
    }, { idempotencyKey: input.idempotencyKey });

    if (error) {
      return { ok: false, error: String(error.message ?? error).slice(0, 500) };
    }
    return { ok: true, id: data?.id };
  } catch (error) {
    return {
      ok: false,
      error: (error instanceof Error ? error.message : String(error)).slice(0, 500),
    };
  }
}

// Made with Bob
