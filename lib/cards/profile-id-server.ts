import { randomBytes } from 'node:crypto';

export function newCardProfileId(): string {
  return `cp_${randomBytes(16).toString('base64url')}`;
}
