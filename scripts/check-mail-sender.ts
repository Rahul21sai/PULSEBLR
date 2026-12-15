import './load-env';
import { checkMailSender } from '../lib/notifications/check-sender';

async function main(): Promise<void> {
  console.log('Checking the subscriber sender only. No database access or email delivery.');
  const { errors, warnings } = await checkMailSender(
    process.env.EMAIL_FROM, process.env.RESEND_API_KEY, process.env.GMAIL_APP_PASSWORD
  );
  for (const issue of errors) console.error('::error::' + issue);
  for (const warning of warnings) console.warn('::warning::' + warning);
  if (errors.length) process.exitCode = 1;
  else if (!warnings.length) console.log('Sender verification passed. No message was sent.');
}

main().catch(() => {
  console.error('::error::Could not complete the sender check. Check the mail secrets and retry.');
  process.exitCode = 1;
});
