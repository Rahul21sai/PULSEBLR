import { mkdtempSync, readFileSync, rmdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { BUBBLEWRAP_ASSETS } from '../scripts/android-verify';

// Exercise the modules the installed CLI resolves, even if npm nests its dependencies.
// Importing our local adapters directly would pass if a clean install bypassed them.
const root = path.resolve(import.meta.dirname, '..');
const cli = createRequire(path.join(root, 'node_modules', '@bubblewrap', 'cli', 'package.json'));
const core = createRequire(cli.resolve('@bubblewrap/core'));
const { unzipFile, untar } = core('./lib/util') as {
  unzipFile(source: string, destination: string): Promise<void>;
  untar(source: string, destination: string): Promise<void>;
};
const jimp = core('jimp') as {
  read(data: Buffer): Promise<{ getMIME(): string }>;
};

describe('Android generator dependency policy', () => {
  it('refuses both SDK archive helpers before attempting file access', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'pulseblr-archives-'));
    try {
      const disabled = /archive extraction is disabled/i;
      await expect(unzipFile(path.join(dir, 'missing.zip'), dir)).rejects.toThrow(disabled);
      await expect(untar(path.join(dir, 'missing.tar'), dir)).rejects.toThrow(disabled);
    } finally {
      rmdirSync(dir);
    }
  });

  it('decodes every checked-in Android icon through the pinned renderer', async () => {
    for (const asset of BUBBLEWRAP_ASSETS) {
      if (asset.contentType !== 'image/png') continue;
      const icon = await jimp.read(readFileSync(path.join(root, asset.file)));
      expect(icon.getMIME(), asset.route).toBe('image/png');
    }
  });

  it('rejects a valid JPEG and an incomplete PNG through the Jimp callback path', async () => {
    const jpeg = await sharp({
      create: { width: 1, height: 1, channels: 3, background: '#ffffff' },
    }).jpeg().toBuffer();
    const signatureOnly = Buffer.from('89504e470d0a1a0a', 'hex');
    const denied = 'Unsupported MIME type: application/octet-stream';
    await expect(jimp.read(jpeg)).rejects.toThrow(denied);
    await expect(jimp.read(signatureOnly)).rejects.toThrow(denied);
  });
});
