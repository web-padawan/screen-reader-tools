import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CHECK_SCRIPT, NVDA_SCRIPT, VOICEOVER_SCRIPT, WRAPPER } from '../src/index.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

const manifest = JSON.parse(fs.readFileSync(`${ROOT}package.json`, 'utf8')) as {
  exports: Record<string, { types: string; default: string }>;
};

describe('package', () => {
  it('has a source module for the types and the code of each export', () => {
    for (const [subpath, { types, default: code }] of Object.entries(manifest.exports)) {
      for (const target of [types, code]) {
        const source = target.replace(/^\.\/dist\//u, 'src/').replace(/\.(?:d\.ts|js)$/u, '.ts');
        assert.ok(fs.existsSync(`${ROOT}${source}`), `${subpath}: ${source}`);
      }
    }
  });

  it('gives the path of each script', () => {
    for (const script of [VOICEOVER_SCRIPT, NVDA_SCRIPT, CHECK_SCRIPT, WRAPPER]) {
      assert.ok(fs.existsSync(script), script);
    }
  });
});
