import { describe, expect, it } from 'vitest';
import { resolveCardPresentation } from '../lib/cards/public-card';

const base = { headline: 'Base bio', photoUrl: 'https://images.example.com/base.jpg' };

describe('card presentation fallback', () => {
  it('uses the base card without a selected presentation', () => {
    expect(resolveCardPresentation(base)).toEqual({ headline: 'Base bio', photoUrl: 'https://images.example.com/base.jpg', eventLabel: null });
  });
  it('applies only published nonempty overrides', () => {
    expect(resolveCardPresentation(base, { enabled: true, headline: 'Event bio', photoUrl: 'https://images.example.com/event.jpg', eventLabel: 'Public event' }))
      .toEqual({ headline: 'Event bio', photoUrl: 'https://images.example.com/event.jpg', eventLabel: 'Public event' });
  });
  it('empty overrides clear back to the base and never invent a public label', () => {
    expect(resolveCardPresentation(base, { enabled: true, headline: '', photoUrl: '', eventLabel: '' }))
      .toEqual({ headline: 'Base bio', photoUrl: 'https://images.example.com/base.jpg', eventLabel: null });
  });
  it('does not emit unsafe legacy photos', () => {
    expect(resolveCardPresentation({ photoUrl: 'javascript:alert(1)' }).photoUrl).toBeNull();
    expect(resolveCardPresentation(base, { enabled: true, photoUrl: 'https://localhost/a' }).photoUrl).toBe(base.photoUrl);
  });
});
