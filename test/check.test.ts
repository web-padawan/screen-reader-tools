import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const CHECK = fileURLToPath(new URL('../src/check.ts', import.meta.url));

test(
  'the VoiceOver check fails for a cache without the profile of the Guidepup manifest',
  {
    skip: process.platform !== 'darwin',
  },
  (t) => {
    const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'sr-check-'));
    t.after(() => fs.rmSync(cache, { recursive: true, force: true }));
    // An old profile version in the cache does not count.
    fs.mkdirSync(path.join(cache, 'voiceover', os.release().split('.', 1)[0]!, '0.0.0-old'), { recursive: true });
    const { status, stdout } = spawnSync(process.execPath, [CHECK, 'voiceover'], {
      encoding: 'utf8',
      env: { ...process.env, GUIDEPUP_SCREEN_READERS_PATH: cache },
    });
    assert.equal(status, 3);
    assert.match(stdout, /^FAIL No Guidepup VoiceOver profile \S+ in /mu);
  },
);
