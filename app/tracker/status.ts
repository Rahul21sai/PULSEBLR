// Display labels only. Keep the existing stored stages, save intent and folder triggers.
export function statusLabel(stage: string, bookmarked = true) {
  if (stage === 'Interested' && bookmarked) return 'Saved';
  if (stage === 'Confirmed') return 'Registered';
  return stage;
}
