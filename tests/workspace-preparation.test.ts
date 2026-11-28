import { describe, expect, it } from 'vitest';
import { readCapturePreparation } from '../lib/people/capture-preparation';
import { workspaceRanking } from '../lib/people/workspace-ranking';
const eventId = '507f1f77bcf86cd799439011';
const folderId = '507f1f77bcf86cd799439012';
describe('capture continuation after response decoding', () => {
  it('drops a valid body after the initiating account/context was cancelled', async () => {
    let resolve!: (value: unknown) => void;
    let current = true;
    const promise = readCapturePreparation(new Promise(done => { resolve = done; }), eventId, () => current);
    current = false;
    resolve({ folder: { _id: folderId, eventId } });
    expect(await promise).toEqual({ kind: 'stale' });
  });
  it('accepts only an owned endpoint response for the requested event', async () => {
    expect(await readCapturePreparation(Promise.resolve({ folder: { _id: folderId, eventId } }), eventId, () => true)).toEqual({ kind: 'existing', folderId });
    expect(await readCapturePreparation(Promise.resolve({ folder: { _id: folderId, eventId: folderId } }), eventId, () => true)).toEqual({ kind: 'invalid' });
    expect(await readCapturePreparation(Promise.resolve({}), eventId, () => true)).toEqual({ kind: 'invalid' });
    expect(await readCapturePreparation(Promise.resolve({ folder: null }), eventId, () => true)).toEqual({ kind: 'missing' });
  });
});
describe('ranking when highlights are disclosed separately', () => {
  const ranked = [{ _id: 'best' }, { _id: 'next' }, { _id: 'later' }];
  const claimed = new Set(['best', 'next']);
  it('keeps the best events visible when the highlights are closed', () => {
    expect(workspaceRanking(ranked, claimed, false)).toEqual(ranked);
  });
  it('subtracts only visible expanded highlights and preserves order and source data', () => {
    expect(workspaceRanking(ranked, claimed, true)).toEqual([{ _id: 'later' }]);
    expect(ranked).toHaveLength(3);
  });
});
