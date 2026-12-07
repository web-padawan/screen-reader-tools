// The VoiceOver options of `runSteps`. A VoiceOver script spreads them and adds its own `open` and `script`.
// Import changes no state.
import { macOSActivate, MacOSApplications, MacOSKeyCodes, MacOSModifiers, voiceOver } from '@guidepup/guidepup';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BROWSER, SEEK_CAPTURE } from './protocol.ts';
import type { ReaderProfile } from './run-loop.ts';
import { VOICEOVER_PREFIXES } from './util.ts';

const run = promisify(execFile);

/** Runs AppleScript. The script gets the arguments as `argv`, so they need no escapes. */
export const appleScript = (script: string, ...args: string[]): Promise<{ stdout: string; stderr: string }> =>
  run('osascript', ['-e', script, ...args]);

/**
 * Returns the macOS application of the browser.
 * @param browser `safari` or `chrome`.
 */
export const browserApp = (browser: string): string =>
  browser === BROWSER.safari ? MacOSApplications.Safari : 'Google Chrome';

/** The options of `runSteps` that each VoiceOver script shares. */
export const voiceOverProfile = {
  reader: voiceOver,
  name: 'VoiceOver',
  prefix: 'VO',
  platform: 'darwin',
  browsers: [BROWSER.safari, BROWSER.chrome],
  // Full capture takes about 7 seconds per Tab. Initial capture takes about 0.5 seconds and gives the same step 1.
  seekCapture: SEEK_CAPTURE.initial,
  stepHelp:
    '  VO+ArrowRight, VO+ArrowLeft (next and previous item), VO+Space (activate),\n' +
    '  VO+Shift+ArrowDown, VO+Shift+ArrowUp (interact, stop interacting),\n' +
    '  VO+<keyboardCommands name>, such as VO+describeItemWithKeyboardFocus (focus report).',
  keys: { codes: MacOSKeyCodes, modifiers: MacOSModifiers },
  focusPrefixes: VOICEOVER_PREFIXES,
  focusSelectorBrowsers: [BROWSER.safari, BROWSER.chrome],
  commands: {
    ArrowRight: (options) => voiceOver.next(options),
    ArrowLeft: (options) => voiceOver.previous(options),
    Space: (options) => voiceOver.act(options),
    'Shift+ArrowDown': (options) => voiceOver.interact(options),
    'Shift+ArrowUp': (options) => voiceOver.stopInteracting(options),
  },
  // Guidepup starts VoiceOver with its own portable profile, so VoiceOver Utility settings do not apply.
  // Instructions off: the "You are currently on..." hints hide short phrases and slow every step.
  start: () => voiceOver.start({ capture: true, settings: { SCRShouldOutputVOInstructions: 0 } }),
  // VoiceOver starts on the front window, so the runner calls this after the start.
  activate: (browser) => macOSActivate(browserApp(browser)),
  async rawPhrase() {
    const script = 'tell application "VoiceOver" to return content of last phrase';
    const { stdout } = await appleScript(script).catch(() => ({ stdout: '' }));
    return stdout.replace(/\n$/u, '');
  },
} satisfies Omit<ReaderProfile, 'script' | 'open'>;
