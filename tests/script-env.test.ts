import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const source = ts.transpileModule(readFileSync('scripts/load-env.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;

function load(content: string, existing: Record<string, string> = {}) {
  const env: Record<string, string> = { ...existing };
  runInNewContext(source, {
    exports: {},
    process: { env, cwd: () => '/fixture' },
    require: (name: string) => name === 'fs'
      ? { existsSync: () => true, readFileSync: () => content }
      : { resolve },
  });
  return env;
}

describe('standalone diagnostic environment loading', () => {
  it.each(['\n', '\r\n'])('loads multiline values with %j endings', ending => {
    expect(load(['# comment', 'MONGODB_URI="mongodb://example/test"', "NEXTAUTH_URL='http://localhost:3207'", ''].join(ending)))
      .toEqual({ MONGODB_URI: 'mongodb://example/test', NEXTAUTH_URL: 'http://localhost:3207' });
  });
  it('keeps explicitly supplied shell values ahead of local files', () => {
    expect(load('MONGODB_URI=local\r\n', { MONGODB_URI: 'shell' }).MONGODB_URI).toBe('shell');
  });
});
