// - Removes its own argument, so the reader script reads its options from `process.argv` as usual.
// - A `stop` line on standard input emits SIGINT in this process, because Node on Windows cannot send SIGINT to a
//   child. The reader script then writes its partial log, stops the reader and closes the browser.
// - Takes the end of standard input as a stop. The parent process is then gone, for example after a restart of a
//   dev server, and nobody reads the log. So start the wrapper with a pipe on standard input, never with `ignore`.
// - Ignores errors of the output streams, so a closed pipe does not end the cleanup.
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [script] = process.argv.splice(2, 1);
if (!script) {
  console.error('Usage: node src/wrapper.ts <reader script> [options]');
  process.exit(2);
}

process.stdout.on('error', () => {});
process.stderr.on('error', () => {});
process.stdin.on('error', () => {});

/** Emits SIGINT when the reader script listens to it. An emit with no listener does nothing. */
function stop() {
  if (process.listenerCount('SIGINT') > 0) process.emit('SIGINT', 'SIGINT');
  else setTimeout(stop, 100).unref();
}

let pending = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk: string) => {
  pending += chunk;
  const lines = pending.split(/\r?\n/u);
  pending = lines.pop() ?? '';
  if (lines.some((line) => line.trim() === 'stop')) stop();
});
process.stdin.on('end', stop);
// An open pipe must not keep the process alive after the run.
process.stdin.unref?.();

await import(pathToFileURL(path.resolve(script)).href);
