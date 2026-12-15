import { describe, expect, it } from 'vitest';
import Home from '../app/page';
import ScanPage from '../app/scan/page';
import TrackerPage from '../app/tracker/page';

describe('release route markers', () => {
  it('identifies the homepage before the session resolves', () => {
    expect(Home().props).toMatchObject({ 'data-pulseblr-route': 'home', className: 'contents' });
  });

  it('identifies Tracker before loading the private workspace or resolving a session', () => {
    expect(TrackerPage().props).toMatchObject({ 'data-pulseblr-route': 'tracker', className: 'contents' });
  });

  it('keeps the scan marker outside its Suspense boundary so prerendered HTML exposes it', () => {
    const page = ScanPage();

    expect(page.props).toEqual(expect.objectContaining({
      'data-pulseblr-route': 'scan',
      className: 'contents',
    }));
  });
});
