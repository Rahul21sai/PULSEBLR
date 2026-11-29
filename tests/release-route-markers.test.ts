import { describe, expect, it } from 'vitest';
import Home from '../app/page';
import ScanPage from '../app/scan/page';

describe('release route markers', () => {
  it('exposes the home marker before the session selects the guest or member view', () => {
    expect(Home().props).toEqual(expect.objectContaining({
      'data-pulseblr-route': 'home',
      className: 'contents',
    }));
  });

  it('keeps the scan marker outside its Suspense boundary so prerendered HTML exposes it', () => {
    const page = ScanPage();

    expect(page.props).toEqual(expect.objectContaining({
      'data-pulseblr-route': 'scan',
      className: 'contents',
    }));
  });
});
