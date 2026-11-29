import { describe, expect, it } from 'vitest';
import { reminderOutcomeLines } from '@/lib/notifications/reminder-run-summary';

describe('public reminder runner logs', () => {
  it('enumerates known outcomes and ignores account data, provider errors and private titles', () => {
    const rows = [
      { outcome: 'failed', email: 'subscriber@example.test', userId: 'private-id',
        error: 'push rejected https://example.test/private-token', nudges: [{ title: 'Private folder' }] },
      { outcome: 'sent' }, { outcome: 'sent' }, { outcome: 'dry-run' },
      { outcome: 'unknown@example.test\n::warning::provider payload' },
    ];
    expect(reminderOutcomeLines(rows)).toEqual(['  sent: 2', '  failed: 1', '  dry-run: 1', '  other: 1']);
    expect(reminderOutcomeLines([])).toEqual([]);
  });
});
