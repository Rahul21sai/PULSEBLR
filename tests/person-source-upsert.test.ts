import { describe, expect, it } from 'vitest';
import { personUpsertSpec } from '../lib/people/service';

const sourceProfileId = 'cp_AbCdEfGhIjKlMnOpQrSt_9';

describe('atomic source profile person claim', () => {
  it('upserts on the uniquely indexed per-user source identifier', () => {
    const spec = personUpsertSpec('recipient', `card:${sourceProfileId}`, { displayName: 'Asha' }, { sourceProfileId, aliases: ['li:asha-rao'] });
    expect(spec.filter).toEqual({ userId: 'recipient', sourceProfileId });
    expect(spec.update.$setOnInsert).toMatchObject({ userId: 'recipient', sourceProfileId, contactKeys: [`card:${sourceProfileId}`, 'li:asha-rao'] });
    expect(spec.update).not.toHaveProperty('$set');
  });

  it('does not add a weak name key when creating a recognised source card', () => {
    const spec = personUpsertSpec('recipient', 'nm:same name', { displayName: 'Same name' }, { sourceProfileId, aliases: ['nm:same name', 'em:asha@example.com'] });
    expect(spec.update.$setOnInsert).toMatchObject({ contactKeys: [`card:${sourceProfileId}`, 'em:asha@example.com'] });
  });
});
