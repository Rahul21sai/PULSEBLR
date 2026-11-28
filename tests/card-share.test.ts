import { describe, expect, it } from 'vitest';
import { cardContextUrl, eventTokenFromCardUrl, selectCardShare } from '../lib/cards/share';
import { toDataURL } from 'qrcode';
import { readBarcodes } from 'zxing-wasm/reader';

const baseURL = 'https://pulseblr.example/c/AbCdEfGhIjKlMnOpQrSt_9';
const eventURL = `${baseURL}?event=EventContextTokenAbC_9`;
const card = { enabled: true, revealPhone: false, displayName: 'Ada', headline: 'Base bio', photoUrl: 'https://images.example.com/base.jpg', url: baseURL,
  activeFolderId: 'other', presentations: [{ folderId: 'saved', folderName: 'Private name', enabled: true, archived: false, url: eventURL, headline: 'Saved event bio', photoUrl: 'https://images.example.com/event.jpg', eventLabel: 'Shared label' }] };

describe('card sharing selection', () => {
  it('builds event links from capabilities without publishing a folder id', () => {
    expect(cardContextUrl(baseURL, 'EventContextTokenAbC_9')).toBe(eventURL);
    expect(cardContextUrl(baseURL, '')).toBeNull();
  });
  it('extracts only an exact generated event URL for owner QR choices', () => {
    expect(eventTokenFromCardUrl(eventURL)).toBe('EventContextTokenAbC_9');
    expect(eventTokenFromCardUrl(`${eventURL}&event=EventContextTokenAbC_9`)).toBeUndefined();
    expect(eventTokenFromCardUrl(`${eventURL}&private=1`)).toBeUndefined();
    expect(eventTokenFromCardUrl(`${eventURL}#fragment`)).toBeUndefined();
    expect(eventTokenFromCardUrl(baseURL)).toBeUndefined();
  });
  it('selects an event QR without changing the active publication pointer', () => {
    expect(selectCardShare(card, 'EventContextTokenAbC_9')).toMatchObject({ url: eventURL, card: { headline: 'Saved event bio', eventLabel: 'Shared label' } });
    expect(card.activeFolderId).toBe('other');
  });
  it('keeps base details and the decoded base QR independent of the active event', async () => {
    const selected = [selectCardShare(card), selectCardShare({ ...card, activeFolderId: 'saved' })];
    for (const result of selected) {
      expect(result).toMatchObject({ url: baseURL, card: { headline: 'Base bio', photoUrl: 'https://images.example.com/base.jpg', eventLabel: null } });
      const png = await toDataURL(result!.url, { errorCorrectionLevel: 'M', margin: 2, width: 400 });
      const decoded = await readBarcodes(new Blob([Buffer.from(png.split(',')[1], 'base64')], { type: 'image/png' }), { formats: ['QRCode'], maxNumberOfSymbols: 1 });
      expect(decoded[0]?.text).toBe(baseURL);
    }
    expect(selectCardShare({ ...card, activeFolderId: 'other' }, 'EventContextTokenAbC_9'))
      .toMatchObject({ url: eventURL, card: { headline: 'Saved event bio', photoUrl: 'https://images.example.com/event.jpg', eventLabel: 'Shared label' } });
  }, 30_000);
  it('never silently swaps an invalid event selection to the base QR', () => {
    expect(selectCardShare(card, 'bad')).toBeNull();
    expect(selectCardShare({ ...card, presentations: [{ ...card.presentations[0], archived: true }] }, 'EventContextTokenAbC_9')).toBeNull();
    expect(selectCardShare({ ...card, enabled: false }, 'EventContextTokenAbC_9')).toBeNull();
  });
});
