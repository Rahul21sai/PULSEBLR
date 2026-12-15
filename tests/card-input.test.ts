import { describe, expect, it } from 'vitest';
import { normalizePhotoUrl, parseCardInput } from '../lib/cards/input';

describe('card preferences', () => {
  it.each(['jade', 'ink', 'ivory'])('validates %s and trims the opt-in location', cardStyle => {
    expect(parseCardInput({ cardStyle, location: '  Bengaluru ', allowGuestReplies: true }))
      .toEqual({ ok: true, value: { cardStyle, location: 'Bengaluru', allowGuestReplies: true } });
    expect(parseCardInput({ allowGuestReplies: false })).toEqual({ ok: true, value: { allowGuestReplies: false } });
  });
  it.each([{ cardStyle: 'other' }, { allowGuestReplies: 'false' }, { location: 'x'.repeat(81) },
    { location: 'City\nEMAIL:fake@example.test' }])('rejects invalid card options %j', input => {
    expect(parseCardInput(input).ok).toBe(false);
  });
});

describe('card photo URL', () => {
  it('accepts an explicit public HTTPS photo', () => {
    expect(normalizePhotoUrl(' https://images.example.com/me.jpg?v=2 ')).toBe('https://images.example.com/me.jpg?v=2');
  });

  it.each([
    'http://images.example.com/me.jpg', 'javascript:alert(1)', 'data:image/png;base64,AAA',
    'https://user:pass@images.example.com/me.jpg', 'https://images.example.com/me.jpg#private',
    'https://localhost/a', 'https://localhost./a', 'https://photos.local/a',
    'https://127.0.0.1/a', 'https://2130706433/a', 'https://10.0.0.1/a',
    'https://[::1]/a', 'https://[::ffff:127.0.0.1]/a', 'https://printer/a',
    'https://images.example.com/\nphoto', '', null, {},
  ])('rejects unsafe or absent photo input %j', value => {
    expect(normalizePhotoUrl(value)).toBeUndefined();
  });
});

describe('card input', () => {
  it.each(['First paragraph\nSecond paragraph', 'First paragraph\r\nSecond paragraph', 'First paragraph\rSecond paragraph'])('preserves bio line breaks %j', headline => {
    expect(parseCardInput({ headline })).toEqual({ ok: true, value: { headline } });
    expect(parseCardInput({ presentation: { folderId: '507f1f77bcf86cd799439011', headline } }))
      .toEqual({ ok: true, value: { presentation: { folderId: '507f1f77bcf86cd799439011', headline } } });
  });
  it.each(['a\0b', 'a\tb', 'a\u000bb', 'a\u001fb'])('blocks non-newline controls in a bio %j', headline => {
    expect(parseCardInput({ headline }).ok).toBe(false);
    expect(parseCardInput({ presentation: { folderId: '507f1f77bcf86cd799439011', headline } }).ok).toBe(false);
  });
  it.each([
    { displayName: 'Name\ncontinued' }, { displayName: '\nName' }, { website: '\nhttps://example.com' },
    { phone: '\r+919876500123' }, { presentation: { folderId: '507f1f77bcf86cd799439011', eventLabel: 'Event\nname' } },
    { presentation: { folderId: '507f1f77bcf86cd799439011', photoUrl: '\nhttps://images.example.com/p.jpg' } },
  ])('keeps line breaks out of non-bio fields %j', body => {
    expect(parseCardInput(body).ok).toBe(false);
  });

  it.each(['@Ada.Builds', 'ada.builds', 'https://www.instagram.com/Ada.Builds/?igsh=public'])('normalizes Instagram profile input %s', instagram => {
    expect(parseCardInput({ instagram })).toEqual({ ok: true, value: { instagram: 'ada.builds' } });
  });

  it('saves named links in order and permits explicit removal of every link', () => {
    expect(parseCardInput({ links: [{ label: ' Demo ', url: 'https://example.com/demo' }, { label: 'Startup', url: 'http://example.org' }] }))
      .toEqual({ ok: true, value: { links: [{ label: 'Demo', url: 'https://example.com/demo' }, { label: 'Startup', url: 'http://example.org/' }] } });
    expect(parseCardInput({ instagram: '', links: [] })).toEqual({ ok: true, value: { instagram: '', links: [] } });
  });

  it('accepts twenty named links with the full permitted label length', () => {
    expect(parseCardInput({ links: Array.from({ length: 20 }, () => ({ label: 'a'.repeat(60), url: 'https://example.com/' })) }).ok).toBe(true);
  });

  it.each([
    { instagram: 'https://instagram.com.evil.example/ada' }, { instagram: 'https://user@instagram.com/ada' },
    { instagram: 'https://www.instagram.com/p/postid/' }, { instagram: 'a'.repeat(31) }, { instagram: 'ada\nname' }, { instagram: '\n' },
    { links: null }, { links: 'https://example.com' }, { links: [{ label: '', url: 'https://example.com' }] },
    { links: [{ label: 'Profile', url: '' }] }, { links: [{ label: 'a'.repeat(61), url: 'https://example.com' }] },
    { links: [{ label: 'URL', url: 'https://example.com/' + 'x'.repeat(2048) }] },
    { links: [{ label: 'Private', url: 'https://user:pass@example.com' }] },
    { links: [{ label: 'Unsafe', url: 'javascript:alert(1)' }] }, { links: [{ label: 'Unsafe', url: 'data:text/html,test' }] },
    { links: [{ label: 'Break\nline', url: 'https://example.com' }] },
    { links: [{ label: 'Unsafe', url: 'https://exa\nmple.com' }] },
    { links: [{ label: 'Unsafe', url: 'https://example.com\\@evil.example' }] },
    { links: [{ label: 'Profile', url: 'https://example.com', ownerId: 'private' }] },
    { links: Array.from({ length: 21 }, () => ({ label: 'A', url: 'https://example.com' })) },
  ])('rejects unsafe social or named link input %j', body => {
    expect(parseCardInput(body).ok).toBe(false);
  });

  it('normalizes supported base fields and preserves explicit clears', () => {
    expect(parseCardInput({ displayName: ' Ada ', linkedin: '@ada', photoUrl: '', activeFolderId: null, revealPhone: false })).toEqual({
      ok: true, value: { displayName: 'Ada', linkedin: 'https://www.linkedin.com/in/ada', photoUrl: '', activeFolderId: null, revealPhone: false },
    });
  });

  it('accepts an explicit event presentation without publishing a private name', () => {
    expect(parseCardInput({ activeFolderId: '507F1F77BCF86CD799439011', presentation: { folderId: '507F1F77BCF86CD799439011', enabled: true, headline: ' Demo ', photoUrl: '', eventLabel: '' } })).toEqual({
      ok: true, value: { activeFolderId: '507f1f77bcf86cd799439011', presentation: { folderId: '507f1f77bcf86cd799439011', enabled: true, headline: 'Demo', photoUrl: '', eventLabel: '' } },
    });
  });

  it.each([
    null, [], 'card', { enabled: 'true' }, { revealPhone: 1 }, { rotate: 1 }, { profileId: 'cp_AbCdEfGhIjKlMnOpQrSt_9' },
    { token: 'chosen-token' }, { website: 'javascript:alert(1)' }, { linkedin: 'https://evil.example/a' },
    { photoUrl: 'https://127.0.0.1/a' }, { displayName: 'x'.repeat(121) },
    { activeFolderId: '' }, { activeFolderId: 'bad' }, { presentation: null },
    { presentation: { folderId: 'bad', enabled: true } },
    { presentation: { folderId: '507f1f77bcf86cd799439011', enabled: 'yes' } },
    { presentation: { folderId: '507f1f77bcf86cd799439011', name: 'Private name' } },
  ])('refuses malformed or unwritable input %j', body => {
    expect(parseCardInput(body).ok).toBe(false);
  });
});
