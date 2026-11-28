import { describe, expect, it } from 'vitest';
import { planCardIdentity } from '../lib/people/identity-resolution';

const profileId = 'cp_AbCdEfGhIjKlMnOpQrSt_9';
const profileKey = `card:${profileId}`;
const otherProfile = 'cp_zbCdEfGhIjKlMnOpQrSt-9';

describe('card source identity planning', () => {
  it('never joins a source card to a weak same-name record', () => {
    expect(planCardIdentity(profileId, [], [{ id: 'typed', contactKeys: ['nm:asha rao'] }])).toEqual({
      personId: null, aliasKeys: [profileKey], conflictIds: [],
    });
  });

  it('keeps different source profiles separate when they only publish the same name', () => {
    expect(planCardIdentity(otherProfile, [], [{ id: 'first', contactKeys: [profileKey], sourceProfileId: profileId }])).toEqual({
      personId: null, aliasKeys: [`card:${otherProfile}`], conflictIds: [],
    });
  });

  it('reuses the canonical source owner after name or channel changes', () => {
    expect(planCardIdentity(profileId, ['li:new-channel'], [
      { id: 'source', contactKeys: [profileKey, 'li:old-channel'], sourceProfileId: profileId },
      { id: 'other', contactKeys: ['li:new-channel'] },
    ], 'source')).toEqual({ personId: 'source', aliasKeys: [profileKey, 'li:new-channel'], conflictIds: ['other'] });
  });

  it('reuses a compatible pre-existing LinkedIn capture and appends the source alias', () => {
    expect(planCardIdentity(profileId, ['li:asha-rao', 'em:asha@example.com'], [
      { id: 'linkedin', contactKeys: ['li:asha-rao'] },
    ])).toEqual({ personId: 'linkedin', aliasKeys: [profileKey, 'li:asha-rao', 'em:asha@example.com'], conflictIds: [] });
  });

  it.each(['em:asha@example.com', 'ph:9876543210'])('can reuse an unambiguous existing durable channel %s', key => {
    expect(planCardIdentity(profileId, [key], [{ id: 'existing', contactKeys: [key] }]).personId).toBe('existing');
  });

  it('does not merge two existing people when different incoming channels belong to each', () => {
    expect(planCardIdentity(profileId, ['li:asha-rao', 'em:asha@example.com'], [
      { id: 'linkedin', contactKeys: ['li:asha-rao'] }, { id: 'email', contactKeys: ['em:asha@example.com'] },
    ])).toEqual({ personId: null, aliasKeys: [profileKey, 'li:asha-rao', 'em:asha@example.com'], conflictIds: ['linkedin', 'email'] });
  });

  it('does not attach a new card source to a different existing card profile', () => {
    expect(planCardIdentity(profileId, ['li:shared'], [{ id: 'other-card', contactKeys: [`card:${otherProfile}`, 'li:shared'], sourceProfileId: otherProfile }]).personId).toBeNull();
  });

  it('declines a lower-tier match when the incoming LinkedIn conflicts with known LinkedIn evidence', () => {
    expect(planCardIdentity(profileId, ['li:different', 'em:asha@example.com'], [{ id: 'existing', contactKeys: ['li:original', 'em:asha@example.com'] }]).personId).toBeNull();
  });

  it('allows a newer lower-tier channel when LinkedIn agrees', () => {
    expect(planCardIdentity(profileId, ['li:asha-rao', 'em:new@example.com'], [{ id: 'existing', contactKeys: ['li:asha-rao', 'em:old@example.com'] }]).personId).toBe('existing');
  });

  it('remembers a source without requiring its previously published channel to remain public', () => {
    expect(planCardIdentity(profileId, [], [{ id: 'source', contactKeys: [profileKey, 'li:asha-rao'] }])).toEqual({ personId: 'source', aliasKeys: [profileKey], conflictIds: [] });
  });
});
