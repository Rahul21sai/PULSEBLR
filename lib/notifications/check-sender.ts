import { Resend } from 'resend';
import { subscriberMailSender } from './email';
import { gmailAppPassword, gmailTransport } from './gmail';

export interface SenderCheck {
  errors: string[];
  warnings: string[];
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
      errors.push('Set GMAIL_APP_PASSWORD to the 16-character Google app password for EMAIL_FROM.');
      return { errors, warnings };
    }
    try {
      const smtp = await gmailTransport(sender.mailbox, pass);
      try {
        await smtp.verify();
      } finally {
        smtp.close();
      }
    } catch {
      errors.push('Gmail SMTP verification failed. Check connectivity, EMAIL_FROM and GMAIL_APP_PASSWORD.');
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
