import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { WRAPPER } from '../src/index.ts';

const SCRIPT = `
process.on('SIGINT', () => { console.log('stopped'); process.exit(130); });
console.log('ready');
setTimeout(() => process.exit(0), 10_000);
`;

function startWrapper() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sr-wrapper-'));
  const script = path.join(dir, 'script.mjs');
  fs.writeFileSync(script, SCRIPT);
  const child = spawn(process.execPath, [WRAPPER, script], { stdio: 'pipe' });
  let stdout = '';
  child.stdout.setEncoding('utf8');
  const ready = new Promise<void>((resolve, reject) => {
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
      if (stdout.includes('ready')) resolve();
    });
    child.on('exit', (code) => {
      reject(new Error(`The wrapper exited with ${code} before the script was ready.`));
    });
  });
  const exit = new Promise<number | null>((resolve) => {
    child.on('exit', (code) => {
      fs.rmSync(dir, { recursive: true, force: true });
      resolve(code);
    });
  });
  return { child, ready, exit, output: () => stdout };
}

describe('wrapper', () => {
  it('stops the script on a stop line', async () => {
    const run = startWrapper();
    try {
      await run.ready;
      run.child.stdin.write('stop\n');
      assert.equal(await run.exit, 130);
      assert.match(run.output(), /stopped/u);
    } finally {
      run.child.kill();
    }
  });

  it('stops the script when standard input ends, because the parent is gone', async () => {
    const run = startWrapper();
    try {
      await run.ready;
      run.child.stdin.end();
      assert.equal(await run.exit, 130);
      assert.match(run.output(), /stopped/u);
    } finally {
      run.child.kill();
    }
  });
});
