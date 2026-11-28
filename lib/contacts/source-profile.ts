import { isCardProfileId } from '../cards/profile-id';

export type SourceProfileInputResult = { ok: true } | { ok: false; field: 'sourceProfileId'; error: string };

export function validateSourceProfileInput(value: unknown): SourceProfileInputResult {
  return value === undefined || isCardProfileId(value)
    ? { ok: true }
    : { ok: false, field: 'sourceProfileId', error: 'Provide a valid public card profile identifier.' };
}

export function editableCapturePatch<T extends object>(patch: T): Omit<T, 'clientId' | 'sourceProfileId' | 'cardSnapshot'> {
  const fields = { ...patch };
  const editable = fields as Record<string, unknown>;
  delete editable.clientId;
  delete editable.sourceProfileId;
  delete editable.cardSnapshot;
  return fields;
}
