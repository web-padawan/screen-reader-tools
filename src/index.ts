// Imports Node built-ins only.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `.ts` in the source, `.js` in the emitted package.
const ext = path.extname(import.meta.url);
const scriptPath = (name: string) => fileURLToPath(new URL(`./${name}${ext}`, import.meta.url));

/** The VoiceOver script. */
export const VOICEOVER_SCRIPT = scriptPath('voiceover');

/** The NVDA script. */
export const NVDA_SCRIPT = scriptPath('nvda');

/** The machine check. */
export const CHECK_SCRIPT = scriptPath('check');

/** The wrapper of a reader script that runs as a child process. */
export const WRAPPER = scriptPath('wrapper');

/**
 * Quits VoiceOver with `osascript`. A killed VoiceOver script leaves VoiceOver on, and VoiceOver then keeps the
 * keyboard commands. An error of the spawn is ignored.
 */
export function quitVoiceOver(): void {
  spawn('osascript', ['-e', 'tell application "VoiceOver" to quit']).on('error', () => {});
}
