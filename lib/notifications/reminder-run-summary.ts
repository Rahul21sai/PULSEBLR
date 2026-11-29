const OUTCOMES = [
  'sent', 'failed', 'partial', 'nothing-due', 'already-sent', 'daily-cap',
  'no-email', 'no-subscription', 'opted-out', 'dry-run', 'send',
] as const;

/** GitHub Actions can expose these logs. Never print addresses, provider errors, or user text. */
export function reminderOutcomeLines(rows: readonly { outcome: string }[]): string[] {
  const counts = new Map<string, number>();
  for (const { outcome } of rows) counts.set(outcome, (counts.get(outcome) ?? 0) + 1);
  const lines = OUTCOMES.flatMap(outcome => {
    const count = counts.get(outcome);
    counts.delete(outcome);
    return count ? [`  ${outcome}: ${count}`] : [];
  });
  const other = [...counts.values()].reduce((total, count) => total + count, 0);
  if (other > 0) lines.push(`  other: ${other}`);
  return lines;
}
