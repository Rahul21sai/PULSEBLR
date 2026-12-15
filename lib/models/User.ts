import mongoose, { Schema, Document, Model } from 'mongoose';
import crypto from 'crypto';
import type { CardLink } from '../contacts/types';
import { MAX_CARD_LINK_LABEL, MAX_CARD_LINKS } from '../cards/input';
import { isCardProfileId } from '../cards/profile-id';
export { newCardProfileId } from '../cards/profile-id-server';
import {
  DIGEST_FREQUENCIES,
  FORMAT_PREFERENCES,
  DEFAULT_PREFERENCES,
  type DigestFrequency,
  type FormatPreference,
} from '@/lib/events/relevance';

/**
 * `card` is the shareable side of the scan feature: the details somebody gets when they
 * scan YOUR QR code. It lives on the user rather than in its own collection because there
 * is exactly one per person and it is read on every card-page request.
 *
 * `token` is what appears in the public URL, NOT the user id. Two reasons:
 *   - the card page is public, so a guessable URL would let anyone enumerate profiles
 *   - the Google `sub` is used as `userId` across every other collection, and putting an
 *     internal identifier in a shareable link is how it ends up somewhere it shouldn't be
 *
 * Rotating the token invalidates every QR already printed or screenshotted, which is the
 * point of having one — but it means the UI has to say so before rotating.
 */
export interface IUserCard {
  cardStyle?: 'jade' | 'ink' | 'ivory';
  location?: string;
  allowGuestReplies?: boolean;
  profileId?: string;
  /** Overrides the Google account name on the card only. */
  displayName?: string;
  headline?: string;
  company?: string;
  role?: string;
  linkedin?: string;
  instagram?: string;
  links?: CardLink[];
  x?: string;
  github?: string;
  website?: string;
  email?: string;
  phone?: string;
  photoUrl?: string;
  activeFolderId?: mongoose.Types.ObjectId | string | null;
  /** Phone is opt-in: it is the one field people regret publishing. */
  revealPhone: boolean;
  /** Off means `/c/<token>` returns 404 even with a valid token. */
  enabled: boolean;
  token: string;
}

/**
 * The subscription calendar feed: one stable secret URL holding every event this user has saved,
 * so Google / Apple / Outlook can subscribe once and stay in sync.
 *
 * ── WHY THE TOKEN IS STORED IN PLAINTEXT, WHEN `McpToken` HASHES ITS OWN ─────────────────────
 * `lib/models/McpToken.ts` stores a SHA-256 of its bearer token and can therefore never show it
 * again. That is right for a credential a human pastes into a config file once. It is wrong here,
 * for two independent reasons, either of which alone settles it:
 *
 *   1. A CALENDAR CLIENT POLLS UNAUTHENTICATED, REPEATEDLY, FOREVER. Google's "From URL" field
 *      has nowhere to put a header, so the secret has to be IN the URL — and the server must be
 *      able to resolve that URL back to a user on every poll, which a one-way hash of a
 *      43-character random string cannot do cheaply or at all.
 *   2. THE USER HAS TO BE ABLE TO COPY IT AGAIN. Subscribing a second device (phone after laptop)
 *      means returning to Settings and reading the same URL. A hashed token makes "show me my
 *      link" impossible, so every extra device would need a rotation — which breaks the device
 *      already subscribed. The feature would fight itself.
 *
 * So this follows the `card.token` precedent (see `IUserCard`), which is the same shape of
 * problem: a secret in a URL that a stranger's device fetches with no session.
 *
 * ── HARDENED BEYOND THE CARD TOKEN, IN TWO WAYS ──────────────────────────────────────────────
 *   · 32 bytes of CSPRNG rather than 16. The card token guards a page whose contents its owner
 *     chose to publish; this one guards their whole saved-events list, including private
 *     hand-entered events with venue and notes. 256 bits is not meaningfully more expensive and
 *     the two are not the same kind of secret.
 *   · `enabled` DEFAULTS TO FALSE. A leaked token is therefore not sufficient on its own, and —
 *     the part that matters more — the user gets a kill switch that is NOT a rotation. Rotating
 *     to stop a leak also silently breaks every calendar the user legitimately subscribed, and
 *     they find out by noticing events stopped appearing. Switching off is reversible and
 *     obvious.
 *
 * `lastPolledAt` is the one piece of feedback that tells a user the subscription is actually
 * working, which is otherwise unknowable: calendar clients poll on their own schedule and report
 * nothing. It is written by the public feed route, COALESCED (see that route) so a hammered token
 * cannot turn a read endpoint into one write per request.
 */
export interface IUserCalendarFeed {
  /** What appears in the subscription URL. Never the user id — see the note above and `IUserCard`. */
  token: string;
  /** Off means the feed 404s even with a valid token. Defaults to false; a kill switch, not a rotation. */
  enabled: boolean;
  /** When the current token was minted. Resets on rotation, which is the point. */
  createdAt?: Date;
  /** Last time any calendar client fetched the feed. Written coalesced by the public route. */
  lastPolledAt?: Date;
}

export interface IUser extends Document {
  name: string;
  email: string;
  image?: string;
  googleId: string;
  /** Set only when a new account completes Google sign-in from a directory preview. */
  previewSignupAt?: Date;
  card?: IUserCard;
  /** The subscription calendar feed. See `IUserCalendarFeed` for why the token is not hashed. */
  calendarFeed?: IUserCalendarFeed;
  /**
   * Companies whose people are worth flagging in the contacts table.
   *
   * Per-user and stored, replacing the module-level array in `lib/helpers/phase6.ts` whose
   * `getTargetCompanies()` returned it BY REFERENCE — so `addTargetCompany()` mutated a
   * process-global shared by every user of the deployment.
   */
  targetCompanies: string[];
  /**
   * The user's own tag vocabulary for people. Lowercase, canonicalised by
   * `canonicaliseTags()` in `lib/contacts/service.ts` — the same function that canonicalises
   * `Contact.tags`, so a vocabulary entry and the tag stored on a person are always the same
   * string and the facet cannot split.
   */
  contactTags: string[];
  /**
   * The morning-after follow-up push ("You met 4 people at GIDS…"). ABSENT MEANS ON; only an explicit
   * `false` turns it off. Read by `followUpNudgesEnabled()` in
   * `lib/notifications/followup-nudge-policy.ts`, which records why default-on is not a silent opt-in
   * (the precondition is a `PushSubscription` row, i.e. a click plus an OS permission grant). Written
   * only by `PUT /api/me/follow-up-nudges`. Top-level rather than inside `preferences`, because that
   * sub-document is owned by the onboarding stream's validator and this is not an onboarding answer.
   */
  pushFollowUpNudges?: boolean;
  /**
   * What this user told us in onboarding, plus how they want to be contacted.
   *
   * ── SHAPE LIVES IN `lib/events/relevance.ts`, NOT HERE. ──────────────────────────────────────
   * The vocabulary (`FORMAT_PREFERENCES`, `DIGEST_FREQUENCIES`) and the default object are
   * imported from that pure module, exactly as `lib/models/TrackerEntry.ts` imports
   * `TRACKER_STATUSES` from `lib/tracker/validate.ts`. That is what makes the set the API
   * validates against the same set the schema enforces — and it lets the onboarding screen, a
   * client component, render the choices without pulling mongoose into the browser bundle.
   *
   * ── TWO STREAMS READ THIS OBJECT, AND THAT IS DELIBERATE. ────────────────────────────────────
   * `topics` / `areas` / `format` / `evenings` are the FEED's — read by
   * `lib/events/relevance.ts` to rank "For you". `remindersEnabled` / `digestFrequency` are the
   * NOTIFICATIONS stream's — read by `lib/notifications/` for saved-event reminders and the
   * digest, and scored by nothing. One object rather than two because they are answers to one
   * conversation and are read on the same round trip; each half is commented so a change to one
   * does not get made on the assumption it affects the other.
   *
   * ── ABSENCE IS THE NORMAL STATE. ─────────────────────────────────────────────────────────────
   * Every existing user predates this field. Never read it directly — go through
   * `readPreferences()` in the relevance module, which coerces a missing, partial or
   * since-invalidated value into a complete object. An empty `topics`/`areas`/`evenings` with
   * `format: 'any'` scores every event identically, so a user who skips onboarding gets today's
   * feed rather than an empty one. `default: () => ({ ...DEFAULT_PREFERENCES })` is a FACTORY for
   * the same reason `targetCompanies` spreads its seed list: no two documents may share one
   * object instance.
   */
  preferences: IUserPreferences;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * The stored preference document.
 *
 * Structurally `UserPreferences` from `lib/events/relevance.ts` plus `onboardedAt`, which is
 * server-set bookkeeping rather than a preference and therefore is NOT part of the payload the
 * API accepts. It records that the user has BEEN ASKED — set on any successful save and on an
 * explicit skip — so the prompt in the feed stops appearing. `null`/absent means never asked,
 * which is the only state that shows the prompt.
 */
export interface IUserPreferences {
  topics: string[];
  areas: string[];
  format: FormatPreference;
  /** IST day-of-week, 0 = Sunday. See `UserPreferences.evenings`. */
  evenings: number[];
  /** SHARED with lib/notifications/. */
  remindersEnabled: boolean;
  /** SHARED with lib/notifications/. */
  digestFrequency: DigestFrequency;
  onboardedAt?: Date | null;
}

const CardLinkSchema = new Schema<CardLink>({
  label: { type: String, trim: true, required: true, maxlength: MAX_CARD_LINK_LABEL },
  url: { type: String, trim: true, required: true, maxlength: 2048 },
}, { _id: false });

const UserCardSchema = new Schema<IUserCard>(
  {
    profileId: { type: String, validate: (value?: string) => value === undefined || isCardProfileId(value) },
    displayName: { type: String, trim: true, maxlength: 120 },
    headline: { type: String, trim: true, maxlength: 200 },
    company: { type: String, trim: true, maxlength: 120 },
    role: { type: String, trim: true, maxlength: 120 },
    linkedin: { type: String, trim: true },
    instagram: { type: String, trim: true, maxlength: 30 },
    links: { type: [CardLinkSchema], default: [], validate: (links: CardLink[]) => links.length <= MAX_CARD_LINKS },
    x: { type: String, trim: true },
    github: { type: String, trim: true },
    website: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    phone: { type: String, trim: true },
    photoUrl: { type: String, trim: true, maxlength: 2048 },
    activeFolderId: { type: Schema.Types.ObjectId, ref: 'Folder', default: null },
    cardStyle: { type: String, enum: ['jade', 'ink', 'ivory'], default: 'jade' },
    location: { type: String, trim: true, maxlength: 80 },
    allowGuestReplies: { type: Boolean, default: false },
    revealPhone: { type: Boolean, default: false },
    enabled: { type: Boolean, default: false },
    token: { type: String, required: true },
  },
  { _id: false }
);

/**
 * `_id: false` like `UserCardSchema`: one embedded object per user, never queried on its own.
 *
 * `enabled` defaults to FALSE, and that default is the kill switch described in
 * `IUserCalendarFeed` — not a formality. `createdAt` has no `default: Date.now` because the token
 * and its birthday are minted together in one place (`newCalendarFeedToken()`'s two call sites),
 * and a schema default here would silently stamp a creation date on a rotation that forgot to.
 */
const UserCalendarFeedSchema = new Schema<IUserCalendarFeed>(
  {
    token: { type: String, required: true },
    enabled: { type: Boolean, default: false },
    createdAt: { type: Date },
    lastPolledAt: { type: Date },
  },
  { _id: false }
);

/**
 * `_id: false` like `UserCardSchema` — it is one embedded object per user, never queried on its
 * own, so an id would be noise in every document.
 *
 * Enums come from the imported vocabularies, so the schema cannot accept a value the API rejects
 * or vice versa. `evenings` is deliberately NOT enum-constrained to 0-6 by mongoose: the range
 * check belongs in `mergePreferences`, which runs before `connectDB()` and can answer 400 with
 * the field named, rather than in the schema, where a bad value becomes a ValidationError that a
 * route then has to catch to avoid leaking the model name and path.
 */
const UserPreferencesSchema = new Schema<IUserPreferences>(
  {
    topics: { type: [String], default: [] },
    areas: { type: [String], default: [] },
    format: { type: String, enum: FORMAT_PREFERENCES, default: DEFAULT_PREFERENCES.format },
    evenings: { type: [Number], default: [] },
    remindersEnabled: { type: Boolean, default: DEFAULT_PREFERENCES.remindersEnabled },
    digestFrequency: {
      type: String,
      enum: DIGEST_FREQUENCIES,
      default: DEFAULT_PREFERENCES.digestFrequency,
    },
    onboardedAt: { type: Date, default: null },
  },
  { _id: false }
);

const UserSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    image: { type: String, trim: true },
    googleId: { type: String, required: true, unique: true, index: true },
    previewSignupAt: { type: Date, index: { sparse: true } },
    card: { type: UserCardSchema },
    /**
     * ⚠ SAME STALE-SCHEMA TRAP AS `preferences` BELOW, AND IT BIT DURING THIS WORK.
     *
     * `User` is an EXISTING model behind the `mongoose.models.X || mongoose.model(...)` hot-reload
     * guard, so a dev server that has already touched it keeps the OLD schema for its whole life
     * and silently drops writes to `calendarFeed` — no error, the in-memory document even reports
     * the value, and only the database disagrees. RESTART `npm run dev` after pulling this.
     * Persistence for this field was verified from a fresh `tsx` process
     * (`scripts/diag-calendar-feed.ts`), never from a running dev server, for exactly that reason.
     */
    calendarFeed: { type: UserCalendarFeedSchema },
    targetCompanies: { type: [String], default: () => [...DEFAULT_TARGET_COMPANIES] },
    /**
     * The user's own tag vocabulary for people they have met.
     *
     * WHY IT LIVES HERE RATHER THAN IN A `Tag` COLLECTION. The People page's tag facet is built
     * from the UNION of this list and `Contact.distinct('tags')`, and each half covers the other's
     * gap: `distinct` alone cannot represent a tag that has been created but not yet applied to
     * anybody, and this list alone would miss a tag that arrived on a contact before the
     * vocabulary knew about it (an offline capture, or the CSV of a folder somebody else set up).
     *
     * A `Tag` collection would buy a `{ userId, slug }` unique index and a rename that cascades
     * over `Contact.tags[]`. That is real machinery, and nothing has asked for rename yet — so
     * this follows `targetCompanies` exactly: a per-user string list on the User document, read
     * through one accessor in `lib/contacts/service.ts`.
     *
     * Seeded EMPTY, unlike `targetCompanies`. A default tag list would be this app guessing how
     * somebody labels the people they meet, and every unused seed tag is a facet row with nobody
     * in it.
     *
     * Read it with `ensureUser()`, never `findOne` — a valid session can legitimately have no
     * `User` row, which is what made `/api/me/card` return 404.
     */
    contactTags: { type: [{ type: String, maxlength: 40 }], default: [] },
    /**
     * A FACTORY default, never a shared literal — the same rule `targetCompanies` follows, and for
     * the reason recorded there: `getTargetCompanies()` once returned a module-level array by
     * reference and `addTargetCompany()` mutated a process-global shared by every user.
     *
     * ⚠ ADDING THIS FIELD HITS THE WARNING AT THE TOP OF CLAUDE.md. `User` is an EXISTING model
     * behind the `mongoose.models.X || mongoose.model(...)` hot-reload guard, so a dev server that
     * has already touched it keeps the OLD schema for its whole life and silently drops writes to
     * `preferences` — no error, the in-memory document even shows the value, and only the database
     * disagrees. RESTART `npm run dev` after pulling this, or verify from a fresh `tsx` process.
     */
    preferences: { type: UserPreferencesSchema, default: () => ({ ...DEFAULT_PREFERENCES }) },
    /**
     * NO DEFAULT, deliberately: absence is the "never touched the switch" state and reads as on.
     * ⚠ A FIELD ADDED TO AN EXISTING MODEL — restart `npm run dev` after pulling, or a server holding
     * the old schema drops the write in silence (the warning at the top of CLAUDE.md).
     */
    pushFollowUpNudges: { type: Boolean },
  },
  { timestamps: true }
);

// Resolving `/c/<token>` is a lookup on every public card view. Sparse because most users
// never enable a card.
UserSchema.index({ 'card.token': 1 }, { unique: true, sparse: true });
UserSchema.index({ 'card.profileId': 1 }, { unique: true, sparse: true });

/**
 * Resolving the calendar feed token, which happens on every poll from every subscribed device.
 *
 * SPARSE IS CORRECT HERE, AND THIS IS THE ONE SHAPE WHERE IT IS. CLAUDE.md §9 records `sparse` on
 * a COMPOUND unique index capping every user at one folder, because on a compound key `sparse`
 * omits a document only when EVERY indexed field is missing — so an always-present field like
 * `userId` gets every row indexed with `null` standing in for the one meant to be skipped, and
 * `unique` then permits exactly one such row. This index is SINGLE-FIELD, so `sparse` does what
 * it says: a user with no `calendarFeed` is simply not in the index. Same shape, same reasoning
 * and same options as `card.token` directly above.
 */
UserSchema.index({ 'calendarFeed.token': 1 }, { unique: true, sparse: true });

/**
 * Seed list for a new user's `targetCompanies`.
 *
 * Spread on assignment (`[...DEFAULT_TARGET_COMPANIES]`) so no document ever shares this
 * array instance — the bug in the function this replaces.
 */
export const DEFAULT_TARGET_COMPANIES = [
  'JPMorgan Chase',
  'Goldman Sachs',
  'Visa',
  'Salesforce',
  'Shell',
  'AMD',
  'Google',
  'Microsoft',
  'Amazon',
  'Apple',
  'Atlassian',
  'Stripe',
  'Uber',
  'Razorpay',
] as const;

/**
 * A URL-safe token for a public card page.
 *
 * 16 bytes of CSPRNG entropy. It is the only thing in front of a public endpoint, so it
 * must not be sequential or derived from anything about the user.
 */
export function newCardToken(): string {
  return crypto.randomBytes(16).toString('base64url');
}

/**
 * A URL-safe token for the calendar subscription feed. 32 bytes → 43 base64url characters.
 *
 * TWICE THE ENTROPY OF `newCardToken()`, deliberately. A card publishes what its owner chose to
 * publish; this URL exposes their entire saved-events list, private hand-entered events included.
 * The extra 16 bytes cost nothing and the two are not the same kind of secret — see
 * `IUserCalendarFeed`.
 */
export function newCalendarFeedToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

const User: Model<IUser> =
  mongoose.models.User || mongoose.model<IUser>('User', UserSchema);

export default User;
