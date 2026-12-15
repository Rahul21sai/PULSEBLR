import { Resend } from 'resend';
import { subscriberMailSender } from './email';
import { gmailAppPassword, gmailTransport } from './gmail';

export interface SenderCheck {
  errors: string[];
  warnings: string[];
}

const gmailSenderHint = 'In GitHub Actions, GMAIL_USER takes precedence over EMAIL_FROM.';

// Actions logs are public. Only emit fixed diagnostics, never arbitrary fields from an SMTP error.
function gmailVerificationIssue(error: unknown): string {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  const reply = error && typeof error === 'object' && 'responseCode' in error ? error.responseCode : undefined;
  // A temporary rejection during AUTH can also carry EAUTH. Avoid recommending a password change.
  if (typeof reply === 'number' && reply >= 400 && reply < 500) {
    return 'Gmail reported a temporary SMTP failure. Retry sender verification later.';
  }
  switch (code) {
    case 'EAUTH':
    case 'ENOAUTH':
      return 'Gmail SMTP authentication failed. Check that GMAIL_APP_PASSWORD was generated for the sending account. ' + gmailSenderHint;
    case 'EDNS':
      return 'Gmail SMTP DNS lookup failed. Check DNS on the runner.';
    case 'ETLS':
      return 'Gmail SMTP TLS negotiation failed. Check the runner clock and trusted certificates.';
    case 'ETIMEDOUT':
      return 'Gmail SMTP verification timed out. Check outbound access to port 465 and retry verification.';
    case 'ECONNECTION':
    case 'ESOCKET':
      return 'Gmail SMTP connection failed. Check outbound access to port 465 on the runner.';
    default:
      return 'Gmail SMTP verification failed unexpectedly. Check the SMTP transport setup.';
  }
}

/**
 * Operator diagnostic only. Delivery must still work with send-only keys and during a Domains API
 * outage. Never log an address, domain, credential, DNS record or provider response in Actions.
 */
export async function checkMailSender(from?: string, apiKey?: string, gmailPassword?: string): Promise<SenderCheck> {
  const sender = subscriberMailSender(from);
  const errors = sender.issue ? [sender.issue] : [];
  const warnings: string[] = [];
  if (sender.domain === 'gmail.com') {
    const pass = gmailAppPassword(gmailPassword);
    if (!pass) {
      errors.push('Set GMAIL_APP_PASSWORD to the 16-character app password for the sending account. ' + gmailSenderHint);
      return { errors, warnings };
    }
    try {
      const smtp = await gmailTransport(sender.mailbox, pass);
      try {
        await smtp.verify();
      } finally {
        smtp.close();
      }
    } catch (error) {
      errors.push(gmailVerificationIssue(error));
    }
    return { errors, warnings };
  }
  if (!apiKey?.trim()) {
    errors.push('Configure the RESEND_API_KEY repository secret.');
    return { errors, warnings };
  }

  const resend = new Resend(apiKey);
  let after: string | undefined;
  let verified = false;
  for (let page = 0; page < 10; page++) {
    const { data, error } = await resend.domains.list({ limit: 100, after });
    if (error) {
      if (error.name === 'restricted_api_key') {
        warnings.push('This key cannot list domains. Keep sending-only access and check the domain in Resend.');
      } else if (error.name === 'invalid_api_key' || error.name === 'missing_api_key') {
        errors.push('Resend rejected RESEND_API_KEY. Check the repository secret.');
      } else {
        errors.push('Could not read Resend domain status. Retry the sender check later.');
      }
      return { errors, warnings };
    }

    for (const domain of data.data) {
      const ready = domain.status === 'verified' && domain.capabilities?.sending !== 'disabled';
      verified ||= ready;
      if (domain.name.toLowerCase() !== sender.domain) continue;
      if (domain.capabilities?.sending === 'disabled') {
        errors.push('Sending is disabled for the EMAIL_FROM domain in Resend.');
      } else if (!ready) {
        errors.push('Check DKIM and SPF in Resend, then complete verification for the EMAIL_FROM domain.');
      }
      return { errors, warnings };
    }
    if (!data.has_more) {
      if (!verified) {
        errors.push('No verified sending domain found. Set up DKIM and SPF at https://resend.com/domains.');
      } else if (sender.domain) {
        errors.push('The EMAIL_FROM domain is missing from this Resend account. Check the exact domain or subdomain.');
      }
      return { errors, warnings };
    }
    after = data.data.at(-1)?.id;
    if (!after) break;
  }
  errors.push('Incomplete domain list. Check the exact EMAIL_FROM domain in Resend.');
  return { errors, warnings };
}
