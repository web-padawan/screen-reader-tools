// The VoiceOver options of `runSteps`. A VoiceOver script spreads them and adds its own `open` and `script`.
// Import changes no state. `start` sets the phrase poll and the item text poll of Guidepup.
import { macOSActivate, MacOSApplications, MacOSKeyCodes, MacOSModifiers, voiceOver } from '@guidepup/guidepup';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { BROWSER, SEEK_CAPTURE } from './protocol.ts';
import { log, type ReaderProfile } from './run-loop.ts';
import { VOICEOVER_PREFIXES } from './util.ts';

const run = promisify(execFile);
const require = createRequire(import.meta.url);

/** The constants of the VoiceOver polls that the profile reads or the tests check. */
interface PollConstants {
  SPOKEN_PHRASES_RETRY_COUNT: number;
  SPOKEN_PHRASES_POLL_INTERVAL: number;
  MAX_SPOKEN_PHRASES_POLL_COUNT: number;
  ITEM_TEXT_RETRY_COUNT: number;
}

/**
 * The constants of the VoiceOver polls of Guidepup. The client reads them at each poll, so a change applies
 * to the next command. Guidepup exports no setter.
 */
export const pollConstants = require('@guidepup/guidepup/lib/macOS/VoiceOver/constants.js') as PollConstants;

/**
 * Returns the integer of an environment variable, or the default if the value is empty or not an integer of 0 or
 * more.
 * @param env Default: `process.env`.
 */
export function envInteger(
  name: string,
  fallback: number,
  env: Record<string, string | undefined> = process.env,
): number {
  const text = env[name]?.trim();
  const value = Number(text);
  return text && Number.isInteger(value) && value >= 0 ? value : fallback;
}

// A step ends after this count of polls with the same last phrase. The Guidepup default of 25 adds about 4 seconds
// to each step, and 8 gave the same phrases in Safari and Chrome. SR_VO_STABLE_POLLS overrides it, up to 25.
// Guidepup also skips the phrase of the step before for the first half of this count. So with 8, an announcement
// that starts after about 0.5 seconds can give the old phrase. Raise the count if a step shows the phrase before.
export const stablePolls = envInteger('SR_VO_STABLE_POLLS', 8);

// The item text poll runs beside the phrase poll, and a step waits for both. In a Chrome text field the item text is
// empty, so all 10 Guidepup retries run. A typed key then took about 8 seconds, and a key with item text about 3.
// SR_VO_ITEM_TEXT_RETRIES overrides it. The Tab loop uses the item text as a focus fallback.
export const itemTextRetries = envInteger('SR_VO_ITEM_TEXT_RETRIES', 2);

/**
 * Sets the phrase poll and the item text poll of Guidepup. An empty phrase, such as the echo of Space in Chrome, never
 * becomes stable. So the poll runs to its maximum count. Guidepup sets that count once, from its default stable count
 * of 25, to 100 polls. That took about 29 seconds. So the maximum count is 4 times the stable count, and at least 32.
 */
export function setPollConstants(): void {
  pollConstants.SPOKEN_PHRASES_RETRY_COUNT = Math.min(Math.max(stablePolls, 1), 25);
  pollConstants.MAX_SPOKEN_PHRASES_POLL_COUNT = Math.max(pollConstants.SPOKEN_PHRASES_RETRY_COUNT * 4, 32);
  pollConstants.ITEM_TEXT_RETRY_COUNT = Math.max(itemTextRetries, 1);
}

const MODIFIER_NAMES: Record<string, string> = {
  command: 'Command',
  control: 'Control',
  option: 'Option',
  shift: 'Shift',
};

/** A Guidepup key code command, such as a value of `voiceOver.keyboardCommands`. */
interface KeyCodeCommand {
  keyCode: number | number[];
  modifiers?: string[];
}

/**
 * Returns the key of a key code command for `press`.
 * @return Such as `Control+Option+F4`.
 */
export function keyOf({ keyCode, modifiers = [] }: KeyCodeCommand): string {
  const codeNames = MacOSKeyCodes as unknown as Record<number, string>;
  const codes = Array.isArray(keyCode) ? keyCode : [keyCode];
  return [
    ...modifiers.map((modifier) => MODIFIER_NAMES[modifier] ?? modifier),
    ...codes.map((code) => {
      const name = codeNames[code];
      if (name === undefined) throw new Error(`No key name for the key code ${code}`);
      return name;
    }),
  ].join('+');
}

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
  // Full capture takes about 3 seconds per Tab. Initial capture takes about 0.5 seconds and gives the same step 1.
  seekCapture: SEEK_CAPTURE.initial,
  stepHelp:
    '  VO+ArrowRight, VO+ArrowLeft (next and previous item), VO+Space (activate),\n' +
    '  VO+Shift+ArrowDown, VO+Shift+ArrowUp (interact, stop interacting),\n' +
    '  VO+<keyboardCommands name>, such as VO+describeItemWithKeyboardFocus (focus report).',
  keys: { codes: MacOSKeyCodes, modifiers: MacOSModifiers },
  focusPrefixes: VOICEOVER_PREFIXES,
  focusSelectorBrowsers: [BROWSER.safari, BROWSER.chrome],
  // With 500 ms in Chrome, a late "VoiceOver Settings activity" phrase went into steps 1 to 4, and typed keys went
  // missing. SR_VO_SETTLE_MS overrides it.
  settleMs: envInteger('SR_VO_SETTLE_MS', 2000),
  // Guidepup `perform` brings the VoiceOver app to the front, so the keys of the next steps miss the browser.
  // VoiceOver takes its commands in any app, so press the keys of the command in the browser.
  performKeys: (command, options) =>
    command && typeof command === 'object' && 'keyCode' in command
      ? voiceOver.press(keyOf(command as KeyCodeCommand), options)
      : voiceOver.perform(command as Parameters<typeof voiceOver.perform>[0], options),
  commands: {
    ArrowRight: (options) => voiceOver.next(options),
    ArrowLeft: (options) => voiceOver.previous(options),
    Space: (options) => voiceOver.act(options),
    'Shift+ArrowDown': (options) => voiceOver.interact(options),
    'Shift+ArrowUp': (options) => voiceOver.stopInteracting(options),
  },
  // Guidepup starts VoiceOver with its own portable profile, so VoiceOver Utility settings do not apply.
  // Instructions off: the "You are currently on..." hints hide short phrases and slow every step.
  start() {
    setPollConstants();
    const { SPOKEN_PHRASES_RETRY_COUNT, MAX_SPOKEN_PHRASES_POLL_COUNT, ITEM_TEXT_RETRY_COUNT } = pollConstants;
    log(
      `phrase poll: ${SPOKEN_PHRASES_RETRY_COUNT} stable polls, at most ${MAX_SPOKEN_PHRASES_POLL_COUNT} polls, ` +
        `${ITEM_TEXT_RETRY_COUNT} item text polls, settle ${this.settleMs} ms`,
    );
    return voiceOver.start({ capture: true, settings: { SCRShouldOutputVOInstructions: 0 } });
  },
  // VoiceOver starts on the front window, so the runner calls this after the start.
  activate: (browser) => macOSActivate(browserApp(browser)),
  async rawPhrase() {
    const script = 'tell application "VoiceOver" to return content of last phrase';
    const { stdout } = await appleScript(script).catch(() => ({ stdout: '' }));
    return stdout.replace(/\n$/u, '');
  },
} satisfies Omit<ReaderProfile, 'script' | 'open'>;
