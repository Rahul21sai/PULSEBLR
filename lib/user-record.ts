import { createHash } from 'node:crypto';
import User from './models/User';
import { duplicateKeyFields } from './http/errors';

/**
 * Cards, calendar feed credentials and preferences belong to the authenticated subject.
 * An email can move between subjects (including a dev login and a Google login).
 * When the unique email index is occupied, create a separate subject-owned record.
 */
export async function ensureUser(userId: string, email?: string | null, name?: string | null) {
  const scope = { googleId: userId };
  const owned = await User.findOne(scope);
  if (owned) return owned;

  const normalizedEmail = email?.trim().toLowerCase();
  const placeholder = createHash('sha256').update(userId).digest('hex') + '@placeholder.invalid';
  const displayName = name?.trim() || normalizedEmail?.split('@')[0] || 'PulseBLR user';

  // An indexed upsert also preserves credentials if another request creates the row first.
  const insertOwned = async (address: string) => {
    try {
      return await User.findOneAndUpdate(
        scope,
        { $setOnInsert: { email: address, name: displayName } },
        { upsert: true, returnDocument: 'after', runValidators: true }
      ).orFail();
    } catch (error) {
      const fields = duplicateKeyFields(error);
      if (fields?.includes('email') || fields?.includes('googleId')) {
        const winner = await User.findOne(scope);
        if (winner) return winner;
      }
      throw error;
    }
  };

  try {
    return await insertOwned(normalizedEmail || placeholder);
  } catch (error) {
    const fields = duplicateKeyFields(error);
    if (normalizedEmail && normalizedEmail !== placeholder && fields?.includes('email')) {
      return insertOwned(placeholder);
    }
    throw error;
  }
}
