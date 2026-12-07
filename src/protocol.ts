// This module has no import, so a browser page, the machine check and the reader scripts share it with no side effect.

/** The exit codes of a reader script. */
export const EXIT = { ok: 0, error: 1, usage: 2, unavailable: 3, noFocus: 4 } as const;
export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** The exit code of a reader script after each stop signal: 128 plus the signal number. */
export const SIGNAL_EXIT = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 } as const;
export type StopCode = (typeof SIGNAL_EXIT)[keyof typeof SIGNAL_EXIT];

/** The exit codes of a stopped run. */
export const STOP_CODES: StopCode[] = [SIGNAL_EXIT.SIGHUP, SIGNAL_EXIT.SIGINT, SIGNAL_EXIT.SIGTERM];

/** The levels of a line of the machine check. */
export const CHECK_LEVEL = { ok: 'ok', warn: 'warn', fail: 'FAIL' } as const;
export type CheckLevel = (typeof CHECK_LEVEL)[keyof typeof CHECK_LEVEL];

/** The exit codes of the machine check: no failure, a usage error, and at least one failure. */
export const CHECK_EXIT = { ok: 0, usage: 2, fail: 3 } as const;

/** The reader ids. */
export const READER = { voiceover: 'voiceover', nvda: 'nvda' } as const;
export type ReaderId = (typeof READER)[keyof typeof READER];

/** The browser ids. */
export const BROWSER = { safari: 'safari', chrome: 'chrome', firefox: 'firefox' } as const;
export type BrowserId = (typeof BROWSER)[keyof typeof BROWSER];

/**
 * The results of a focus on the element of `--focus-selector`:
 * - `focused`: the focus is in the element or in its shadow tree.
 * - `unfocused`: the element took no focus, so the first Tab goes to the first stop of the page.
 * - `none`: no element matches the selector.
 */
export const FOCUS_STATE = { focused: 'focused', unfocused: 'unfocused', none: 'none' } as const;
export type FocusState = (typeof FOCUS_STATE)[keyof typeof FOCUS_STATE];

/** The capture modes of the Tab loop. */
export const SEEK_CAPTURE = { full: 'full', initial: 'initial' } as const;
export type SeekCapture = (typeof SEEK_CAPTURE)[keyof typeof SEEK_CAPTURE];

/** A step of the `--scenario` JSON. */
export interface ReaderScenarioStep {
  key: string;
  say?: string;
  expect?: string;
}

/** A resolved `--scenario` JSON with the URL and the browser. */
export interface ReaderScenario {
  url: string;
  browser: string;
  focus?: string;
  focusSelector?: string;
  steps: ReaderScenarioStep[];
}

/** A step of the `--out` JSON: the key and what the reader said for it. */
export interface ReaderEntry {
  say?: string;
  expect?: string;
  key: string;
  spokenPhraseLog: string[];
  raw?: string;
  itemText: string;
  ms: number;
}

/** The `--out` JSON of a reader script. */
export interface ReaderLog {
  reader: string;
  readerVersion?: string;
  guidepup: string;
  browser: string;
  url: string;
  focus?: string;
  focusSelector?: string;
  seekCapture: SeekCapture;
  os: string;
  date: string;
  setup: ReaderEntry[];
  steps: ReaderEntry[];
  error?: string;
}

/** The parts of a key line of the reader script output. */
export interface KeyLine {
  token: string;
  spokenPhraseLog: string[];
}

/** The focus states in a list. */
export const FOCUS_STATES: FocusState[] = Object.values(FOCUS_STATE);

const KEY_LINE = /^\d+(?:\.\d+)?s (\S+): (.*)$/u;

/**
 * Returns the text of a key line after its time: `<token>: <JSON array>`. The run loop adds the time.
 * @param line Such as `{ token: 'Tab', spokenPhraseLog: ['Size'] }`.
 */
export function formatKeyLine({ token, spokenPhraseLog }: KeyLine): string {
  return `${token}: ${JSON.stringify(spokenPhraseLog)}`;
}

/**
 * Parses a line of the reader script of the form `<seconds>s <token>: <JSON array>`.
 * @param line Such as `2.0s Tab: ["Size"]`.
 * @return `null` if the line has another form, or if its value is not a JSON array, such as `abort: SIGINT`.
 */
export function parseKeyLine(line: string): KeyLine | null {
  const match = KEY_LINE.exec(line);
  if (!match) return null;
  let spokenPhraseLog: unknown;
  try {
    spokenPhraseLog = JSON.parse(match[2]!);
  } catch {
    return null;
  }
  return Array.isArray(spokenPhraseLog) ? { token: match[1]!, spokenPhraseLog: spokenPhraseLog.map(String) } : null;
}
