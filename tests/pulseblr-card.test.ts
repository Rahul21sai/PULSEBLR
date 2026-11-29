import { describe, expect, it } from 'vitest';
import { cardResolutionPath, parsePulseblrCardUrl, parsePulseblrExchangePath } from '../lib/scan/pulseblr-card';

const token = 'AbCdEfGhIjKlMnOpQrSt_9';
const origin = 'https://pulseblr.example';

describe('parsePulseblrCardUrl', () => {
  it('preserves a single exact event capability in the fixed local resolution path', () => {
    const eventToken = 'EventContextTokenAbC_9';
    const ref = parsePulseblrCardUrl(`${origin}/c/${token}?event=${eventToken}`, origin);
    expect(ref).toEqual({ token, eventToken });
    expect(cardResolutionPath(ref!)).toBe(`/api/card/${token}?event=${eventToken}`);
  });

  it.each(['event=', 'event=bad', `event=${token}&event=${token}`, `event=${token}&other=value`, `event=%41${token.slice(1)}`])('rejects ambiguous or invalid event queries %s', query => {
    expect(parsePulseblrCardUrl(`${origin}/c/${token}?${query}`, origin)).toBeNull();
  });

  it('recognises only a complete card URL on the trusted origin', () => {
    expect(parsePulseblrCardUrl(`${origin}/c/${token}`, origin)).toEqual({ token });
  });

  it('supports explicitly trusted local and preview origins', () => {
    expect(parsePulseblrCardUrl(`http://localhost:3201/c/${token}`, 'http://localhost:3201')).toEqual({ token });
    expect(parsePulseblrCardUrl(`https://preview.example/c/${token}`, 'https://preview.example/')).toEqual({ token });
  });

  it.each([
    `https://evil.example/c/${token}`,
    `https://pulseblr.example.evil.test/c/${token}`,
    `https://pulseblr.example:444/c/${token}`,
    `http://pulseblr.example/c/${token}`,
    `https://user:pass@pulseblr.example/c/${token}`,
    `https://evil.example@pulseblr.example/c/${token}`,
    `https://@pulseblr.example/c/${token}`,
    `//pulseblr.example/c/${token}`,
    `/c/${token}`,
    `file://pulseblr.example/c/${token}`,
    `javascript:https://pulseblr.example/c/${token}`,
    `${origin}/C/${token}`,
    `${origin}/c/${token}/`,
    `${origin}/c/${token}/other`,
    `${origin}/c/${token}?next=https://evil.example`,
    `${origin}/c/${token}#fragment`,
    `${origin}/c/${token.slice(1)}`,
    `${origin}/c/${token}x`,
    `${origin}/c/AbCdEfGhIjKlMnOpQrSt+9`,
    `${origin}/c%2f${token}`,
    `${origin}/c/%41bCdEfGhIjKlMnOpQrSt_9`,
    `${origin}/c/${token}%2f`,
    `${origin}/x/../c/${token}`,
    `${origin}\\c\\${token}`,
    ` ${origin}/c/${token}`,
    `${origin}/c/${token}\n`,
    `https://pulse\tblr.example/c/${token}`,
  ])('rejects an untrusted or ambiguous URL: %s', raw => {
    expect(parsePulseblrCardUrl(raw, origin)).toBeNull();
  });

  it.each(['', 'not an origin', 'ftp://pulseblr.example', 'https://user@pulseblr.example', `${origin}/c/elsewhere`])(
    'fails closed for invalid trusted configuration: %s', trusted => {
      expect(parsePulseblrCardUrl(`${origin}/c/${token}`, trusted)).toBeNull();
    },
  );
});

describe('exchange invite QR', () => {
  const invite = 'V'.repeat(42) + 'A';
  const path = `/exchange/${invite}`;

  it('opens only the local review path and keeps an exchange distinct from a normal card', () => {
    expect(parsePulseblrExchangePath(origin + path, origin)).toBe(path);
    expect(parsePulseblrExchangePath('http://localhost:3000' + path, 'http://localhost:3000')).toBe(path);
    expect(parsePulseblrCardUrl(origin + path, origin)).toBeNull();
    expect(parsePulseblrExchangePath(origin + '/c/' + token, origin)).toBeNull();
  });

  it.each([
    `https://pulseblr.example.evil.test${path}`,
    `https://user@pulseblr.example${path}`,
    `http://pulseblr.example${path}`,
    `https://pulseblr.example:443@other.example${path}`,
    path,
    origin + path + '?next=/people',
    origin + path + '#fragment',
    origin + path + '/',
    origin + path.slice(0, -1),
    origin + path + 'A',
    origin + '/./' + path.slice(1),
    origin + '/exchange/%41' + invite.slice(1),
    origin + path + '\n',
  ])('does not route an ambiguous or foreign exchange link: %s', raw => {
    expect(parsePulseblrExchangePath(raw, origin)).toBeNull();
  });
});
