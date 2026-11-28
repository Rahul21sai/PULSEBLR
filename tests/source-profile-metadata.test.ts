import { describe, expect, it } from 'vitest';
import { editableCapturePatch, validateSourceProfileInput } from '../lib/contacts/source-profile';

describe('source profile request metadata', () => {
  it.each([undefined, 'cp_AbCdEfGhIjKlMnOpQrSt_9', 'cp_zbCdEfGhIjKlMnOpQrSt-9'])('accepts absent or exact public profile metadata: %s', value => {
    expect(validateSourceProfileInput(value)).toEqual({ ok: true });
  });

  it.each([null, '', true, false, 25, {}, [], 'AbCdEfGhIjKlMnOpQrSt_9', 'google:123', '0123456789abcdef01234567',
    'cp_short', 'cp_AbCdEfGhIjKlMnOpQrSt_9x', ' cp_AbCdEfGhIjKlMnOpQrSt_9', 'cp_AbCdEfGhIjKlMnOpQrSt_9\n',
    'CP_AbCdEfGhIjKlMnOpQrSt_9', 'cp_AbCdEfGhIjKlMnOpQrSt+9'].map(value => [value]))('rejects malformed metadata before a create or sync write: %j', value => {
    expect(validateSourceProfileInput(value)).toMatchObject({ ok: false, field: 'sourceProfileId' });
  });
});

describe('immutable capture metadata', () => {
  it('keeps reviewed channel edits while removing source, idempotency and snapshot replacements', () => {
    const input = { name: 'Corrected name', email: 'new@example.com', note: 'Private reminder', clientId: 'replacement',
      sourceProfileId: 'cp_zbCdEfGhIjKlMnOpQrSt-9', cardSnapshot: { bio: 'Replacement' } };
    expect(editableCapturePatch(input)).toEqual({ name: 'Corrected name', email: 'new@example.com', note: 'Private reminder' });
    expect(input.sourceProfileId).toBe('cp_zbCdEfGhIjKlMnOpQrSt-9');
  });

  it('does not let an older source-less capture gain identity metadata while editing', () => {
    expect(editableCapturePatch({ sourceProfileId: 'cp_AbCdEfGhIjKlMnOpQrSt_9', name: 'Asha' })).toEqual({ name: 'Asha' });
  });
});
