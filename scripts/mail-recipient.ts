import { isMailRecipient } from '../lib/notifications/email';

/** An omitted selector allows the scheduled audience. A broken one must never do so. */
export function onlyMailRecipient(args: readonly string[]): string | undefined {
  const selectors = args.filter(arg => /^--only/i.test(arg));
  if (selectors.length === 0) return undefined;

  const email = selectors[0].slice('--only='.length);
  if (selectors.length !== 1 || !selectors[0].startsWith('--only=') || !isMailRecipient(email)) {
    console.error('Use --only=me@example.com exactly once to target one subscriber.');
    process.exit(2);
  }
  return email;
}
