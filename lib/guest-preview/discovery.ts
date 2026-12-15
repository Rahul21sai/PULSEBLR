/** Only these two browser signals can be counted. Neither needs a URL or event identifier. */
export type DiscoveryActivity = 'directoryViews' | 'registrationClicks';
export const DISCOVERY_HEADER = 'X-PulseBLR-Activity';

export function reportGuestActivity(activity: DiscoveryActivity) {
  // Never delay the organiser's link, resend a failed count, or include the
  // current page's path and search parameters in the Referer.
  void fetch('/api/discovery-activity', {
    method: 'POST',
    headers: { [DISCOVERY_HEADER]: activity },
    mode: 'same-origin',
    referrerPolicy: 'origin',
    keepalive: true,
  }).catch(() => {});
}
