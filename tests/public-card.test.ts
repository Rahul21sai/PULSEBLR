import { describe, expect, it } from 'vitest';
import { projectPublicCard } from '../lib/cards/public-card';

const owner = {
  name: 'Account name', email: 'account@example.com', image: 'https://images.example.com/google.jpg',
  googleId: 'private-google-id', _id: 'private-user-id',
  card: { token: 'private-token', enabled: true, revealPhone: false, displayName: 'Ada',
    headline: 'Engineer', phone: '+919876543210', activeFolderId: 'owned-folder',
    email: 'published@example.com', photoUrl: 'https://images.example.com/base.jpg' },
};

describe('public card privacy allowlist', () => {
  it('keeps guest replies opt-in even on a published card and includes only the chosen location', () => {
    expect(projectPublicCard(owner)).toMatchObject({ allowGuestReplies: false, cardStyle: 'jade', location: null });
    const source = { ...owner, card: { ...owner.card, allowGuestReplies: true, cardStyle: 'ivory' as const, location: '  Bengaluru  ' } };
    const card = projectPublicCard(source);
    expect(card).toMatchObject({ allowGuestReplies: true, cardStyle: 'ivory', location: 'Bengaluru', phone: null });
    expect(card).not.toHaveProperty('token');
    expect(projectPublicCard({ ...source, card: { ...source.card, enabled: false } })).toBeNull();
  });
  it('publishes one independent profile identity across base, context and URL rotation', () => {
    const profileId = 'cp_AbCdEfGhIjKlMnOpQrSt_9';
    const source = { ...owner, card: { ...owner.card, profileId } };
    const eventToken = 'AbCdEfGhIjKlMnOpQrSt_9';
    const folder = { _id: 'different-folder', userId: owner.googleId, cardPresentation: { enabled: true, publicToken: eventToken, headline: 'Event intro' } };
    expect(projectPublicCard(source)?.profileId).toBe(profileId);
    expect(projectPublicCard(source, folder, eventToken)?.profileId).toBe(profileId);
    const rotated = { ...source, card: { ...source.card, token: 'RotatedUrlCapability_9' } };
    expect(projectPublicCard(rotated)?.profileId).toBe(profileId);
    expect(projectPublicCard({ ...source, card: { ...source.card, enabled: false } })).toBeNull();
    expect(JSON.stringify(projectPublicCard(source))).not.toContain(owner.googleId);
    expect(JSON.stringify(projectPublicCard(source))).not.toContain(owner._id);
  });
  it.each([undefined, null, 'google-user-id', '507f1f77bcf86cd799439011'])('still reads a legacy card without publishing invalid identity %j', profileId => {
    expect(projectPublicCard({ ...owner, card: { ...owner.card, profileId: profileId as string } }))
      .toMatchObject({ displayName: 'Ada', headline: 'Engineer', profileId: null });
  });
  it('an explicit published event link survives switching the active presentation', () => {
    const eventToken = 'AbCdEfGhIjKlMnOpQrSt_9';
    const folder = { _id: 'different-folder', userId: owner.googleId, cardPresentation: { enabled: true, publicToken: eventToken, headline: 'Saved event bio', eventLabel: 'Public event' } };
    expect(projectPublicCard(owner, folder, eventToken)).toMatchObject({ headline: 'Saved event bio', eventLabel: 'Public event' });
  });

  it.each(['', 'bad', 'DifferentCapTokenAbCd_1'])('fails closed for an invalid or mismatched explicit event token %s', eventToken => {
    expect(projectPublicCard(owner, { _id: 'owned-folder', userId: owner.googleId, cardPresentation: { enabled: true, publicToken: 'AbCdEfGhIjKlMnOpQrSt_9' } }, eventToken)).toBeNull();
  });

  it.each([
    { userId: 'someone-else' }, { archivedAt: new Date() }, { implicit: true },
    { cardPresentation: { enabled: false, publicToken: 'AbCdEfGhIjKlMnOpQrSt_9' } },
  ])('does not fall back from an unavailable explicit event context', patch => {
    const folder = { _id: 'owned-folder', userId: owner.googleId, cardPresentation: { enabled: true, publicToken: 'AbCdEfGhIjKlMnOpQrSt_9' }, ...patch };
    expect(projectPublicCard(owner, folder, 'AbCdEfGhIjKlMnOpQrSt_9')).toBeNull();
  });

  it('publishes only chosen card fields, keeping account data and hidden phone private', () => {
    expect(projectPublicCard(owner)).toEqual({ displayName: 'Ada', headline: 'Engineer', company: null,
      cardStyle: 'jade', location: null, allowGuestReplies: false,
      role: null, linkedin: null, x: null, github: null, website: null,
      email: 'published@example.com', phone: null, photoUrl: 'https://images.example.com/base.jpg', eventLabel: null,
      instagram: null, links: [], profileId: null });
  });

  it('never publishes an account photo or account email implicitly', () => {
    const result = projectPublicCard({ ...owner, card: { enabled: true, revealPhone: false } });
    expect(result?.photoUrl).toBeNull();
    expect(result?.email).toBeNull();
  });

  it('does not turn unsafe legacy link values into public actions', () => {
    expect(projectPublicCard({ ...owner, card: { ...owner.card, website: 'javascript:alert(1)', linkedin: 'data:text/html,script' } }))
      .toMatchObject({ website: null, linkedin: null });
  });

  it('publishes only normalized social and named link fields', () => {
    const legacyLinks = [{ label: ' Demo ', url: 'https://example.com/demo', privateNote: 'do not publish' },
      { label: 'Unsafe', url: 'javascript:alert(1)' }];
    const result = projectPublicCard({ ...owner, card: { ...owner.card, instagram: 'https://www.instagram.com/Ada.Builds/',
      links: legacyLinks } });
    expect(result).toMatchObject({ instagram: 'ada.builds', links: [{ label: 'Demo', url: 'https://example.com/demo' }] });
    expect(JSON.stringify(result)).not.toContain('do not publish');
  });

  it('publishes phone only after a boolean opt-in', () => {
    expect(projectPublicCard({ ...owner, card: { ...owner.card, revealPhone: true } })?.phone).toBe('+919876543210');
    expect(projectPublicCard({ ...owner, card: { ...owner.card, revealPhone: 'true' as unknown as boolean } })?.phone).toBeNull();
  });

  it.each([undefined, { enabled: false }, { enabled: 'true' }])('refuses disabled or absent card %j', card => {
    expect(projectPublicCard({ ...owner, card: card as typeof owner.card })).toBeNull();
  });

  it('keeps the base introduction independent of an active published event', () => {
    expect(projectPublicCard(owner, { _id: 'owned-folder', userId: owner.googleId, name: 'Private folder',
      cardPresentation: { enabled: true, headline: 'Building a demo', eventLabel: 'Demo night' } })).toMatchObject({
      headline: 'Engineer', eventLabel: null, photoUrl: 'https://images.example.com/base.jpg',
    });
    const output = JSON.stringify(projectPublicCard(owner, { _id: 'owned-folder', userId: owner.googleId, name: 'Private folder', cardPresentation: { enabled: true } }));
    expect(output).not.toContain('owned-folder');
    expect(output).not.toContain('Private folder');
    expect(output).not.toContain('private-google-id');
  });

  it.each([
    { _id: 'owned-folder', userId: 'someone-else', cardPresentation: { enabled: true, headline: 'Secret' } },
    { _id: 'other-folder', userId: owner.googleId, cardPresentation: { enabled: true, headline: 'Secret' } },
    { _id: 'owned-folder', userId: owner.googleId, archivedAt: new Date(), cardPresentation: { enabled: true, headline: 'Secret' } },
    { _id: 'owned-folder', userId: owner.googleId, cardPresentation: { enabled: false, headline: 'Secret' } },
  ])('ignores event context when no explicit event token was supplied', folder => {
    expect(projectPublicCard(owner, folder)?.headline).toBe('Engineer');
    expect(projectPublicCard(owner, folder)?.eventLabel).toBeNull();
  });
});
