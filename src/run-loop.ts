import type { CommandOptions } from '@guidepup/guidepup';
import type { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { type BrowserType, chromium, firefox, type Page } from 'playwright';
import {
  BROWSER,
  EXIT,
  type ExitCode,
  formatKeyLine,
  type ReaderEntry,
  type ReaderLog,
  SEEK_CAPTURE,
  type SeekCapture,
  SIGNAL_EXIT,
} from './protocol.ts';
import {
  checkUrl,
  containsFocus,
  type Keys,
  logName,
  parseRunOptions,
  stripPrefixes,
  targetExpression,
} from './util.ts';

const PLATFORMS: Partial<Record<NodeJS.Platform, string>> = { darwin: 'macOS', win32: 'Windows' };

export const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const t0 = Date.now();
export const log = (text: string): void => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${text}`);

/** An error that ends the run with a given exit code and no stack trace. */
export class ExitError extends Error {
  readonly code: ExitCode;

  constructor(message: string, code: ExitCode) {
    super(message);
    this.code = code;
  }
}

/** The parts of a Guidepup reader, such as `voiceOver` or `nvda`, that the run loop uses. */
export interface GuidepupReader {
  readonly version: string;
  readonly keyboardCommands: Record<string, unknown>;
  stop(): Promise<void>;
  clearSpokenPhraseLog(): Promise<void>;
  spokenPhraseLog(): Promise<string[]>;
  itemText(): Promise<string>;
  press(key: string, options?: CommandOptions): Promise<void>;
  perform(command: unknown, options?: CommandOptions): Promise<void>;
}

/** A reader command of a manual step. */
export type ReaderCommand = (options: CommandOptions) => Promise<void>;

/** Closes what `open` opened. */
export type Close = () => Promise<void>;

/** The values of a reader script for `runSteps`. */
export interface ReaderProfile {
  /** The Guidepup reader, such as `voiceOver` or `nvda`. */
  reader: GuidepupReader;
  /** The reader name, such as `VoiceOver`. Its lower case starts the log name. */
  name: string;
  /** The step prefix of reader commands, such as `VO`. */
  prefix: string;
  /** The only platform that runs the reader. */
  platform: NodeJS.Platform;
  /** The supported `--browser` values. The first is the default. */
  browsers: string[];
  /** The default capture of the Tab loop. */
  seekCapture: SeekCapture;
  /** The script path for the usage line. */
  script: string;
  /** The reader commands for the usage text. */
  stepHelp: string;
  /** Reader commands by step name. */
  commands: Record<string, ReaderCommand>;
  /** The Guidepup key codes and modifiers of the OS. */
  keys: Keys;
  /** Opens the page and returns the close function. */
  open(browser: string, url: string, focusSelector?: string): Promise<Close>;
  /** Starts the reader with full capture. */
  start(): Promise<void>;
  /** Brings the browser to the front. */
  activate(browser: string): Promise<void>;
  /** Performs a keyboard command of the reader, such as a `keyboardCommands` value. Default: `reader.perform`. */
  performKeys?(command: unknown, options: CommandOptions): Promise<void>;
  /** Returns the last phrase as the reader has it. */
  rawPhrase?(): Promise<string>;
  /** Announcements before the item that --focus must not match. */
  focusPrefixes?: RegExp[];
  /** The browsers whose `open` supports --focus-selector. Default: `['chrome']`. */
  focusSelectorBrowsers?: string[];
  /** The wait for the window announcements after the activation. Default 2000. */
  settleMs?: number;
}

/** The process parts that a test replaces. */
export interface HostOptions {
  /** The arguments. Default: the arguments after the script path. */
  argv?: string[];
  /** Default: `process.platform`. */
  platform?: NodeJS.Platform;
  /** The source of SIGINT, SIGTERM and SIGHUP. Default: `process`. */
  signals?: EventEmitter;
  /** Ends the process after an abort. Default: `process.exit`. */
  exit?(code: number): void;
}

const toCapture = (mode: SeekCapture): CommandOptions['capture'] => (mode === SEEK_CAPTURE.initial ? 'initial' : true);

/**
 * Focuses the element of the selector, then presses Shift+Tab, so that the next Tab lands on the element.
 * @param selector A CSS selector, or XPath if it starts with `/` or `(`.
 * @return False if the element took no focus. The page then reloads, so the Tab loop starts at the page start.
 */
export async function focusBefore(page: Page, selector: string): Promise<boolean> {
  const target = (await page.evaluateHandle<Element | null>(targetExpression(selector))).asElement();
  if (!target) throw new ExitError(`No element matches ${selector}`, EXIT.noFocus);
  // The focus method of a custom element can delegate the focus to an inner element.
  await target.evaluate((element) => (element as HTMLElement).focus());
  if (await target.evaluate(containsFocus)) {
    await page.keyboard.press('Shift+Tab');
    log(`pre-focus: Shift+Tab from ${selector}`);
    return true;
  }
  await page.reload();
  log(`pre-focus: ${selector} took no focus, the Tab loop starts at the page start`);
  return false;
}

// `moz-firefox` is the installed Firefox through WebDriver BiDi, not the Playwright build of Firefox.
const BROWSERS: Record<string, { type: BrowserType; channel: string }> = {
  [BROWSER.chrome]: { type: chromium, channel: 'chrome' },
  [BROWSER.firefox]: { type: firefox, channel: 'moz-firefox' },
};

/**
 * Opens the page in the installed Google Chrome or Firefox through Playwright, with a new profile.
 * @param options `prefs` are Firefox preferences. With `focusSelector`, the first Tab of the run lands on that
 *   element.
 */
export async function openBrowser(
  name: string,
  url: string,
  {
    args = [],
    prefs,
    focusSelector,
  }: { args?: string[]; prefs?: Record<string, string | number | boolean>; focusSelector?: string | undefined } = {},
): Promise<{ title: string; close: Close }> {
  const { type, channel } = BROWSERS[name]!;
  const browser = await type.launch({ channel, headless: false, args, ...(prefs && { firefoxUserPrefs: prefs }) });
  try {
    const page = await browser.newPage();
    await page.goto(url);
    if (focusSelector) await focusBefore(page, focusSelector);
    await page.bringToFront();
    return { title: await page.title(), close: () => browser.close() };
  } catch (error) {
    await browser.close();
    throw error;
  }
}

/**
 * Runs the steps with one screen reader and writes the log.
 * @return The exit code.
 */
export async function runSteps(options: ReaderProfile, hostOptions: HostOptions = {}): Promise<number> {
  const host: Required<HostOptions> = {
    argv: process.argv.slice(2),
    platform: process.platform,
    signals: process,
    exit: (code) => process.exit(code),
    ...hostOptions,
  };
  const { reader, name, prefix, platform, browsers, seekCapture, script, stepHelp, commands } = options;
  const usage =
    `Usage: node ${script} --url <url> [--browser ${browsers.join('|')}] [--focus <regex>]` +
    ' [--focus-selector <css>]\n  [--steps <key,key,...> | --scenario <file.json>] [--seek-capture full|initial]' +
    ' [--max-tabs <n>]\n  [--timeout <seconds>] [--out <file.json>]\n' +
    `Defaults: --browser ${browsers[0]}, --seek-capture ${seekCapture}, --max-tabs 20,` +
    ' --timeout 540.\nPass a value that starts with "-" as --option=value.\n' +
    `Steps: a key such as Tab, Shift+Tab, ArrowDown, End, Enter, Escape, Space or a letter, or a ${name} command:\n` +
    `${stepHelp}\nExit codes: 0 done, 1 run error, 2 usage, 3 platform or URL, 4 no focus match.`;

  let parsed;
  try {
    parsed = parseRunOptions(host.argv, options);
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${usage}`);
    return EXIT.usage;
  }
  if (parsed.help) {
    console.log(usage);
    return EXIT.ok;
  }
  if (host.platform !== platform) {
    console.error(`${name} runs on ${PLATFORMS[platform]} only. This is ${host.platform}.`);
    return EXIT.unavailable;
  }

  const { run, focus, maxTabs, timeout } = parsed;
  const { url, browser, focusSelector, steps } = run;
  const outFile = path.resolve(
    parsed.out ??
      path.join(
        os.tmpdir(),
        'screen-reader-skills',
        `${logName({ reader: name, browser, url, date: new Date() })}.json`,
      ),
  );
  const result: ReaderLog = {
    reader: name,
    readerVersion: undefined,
    guidepup: (createRequire(import.meta.url)('@guidepup/guidepup/package.json') as { version: string }).version,
    browser,
    url,
    ...(run.focus !== undefined && { focus: run.focus }),
    ...(focusSelector !== undefined && { focusSelector }),
    seekCapture: parsed.seekCapture,
    os: `${os.type()} ${os.release()}`,
    date: new Date().toISOString(),
    setup: [],
    steps: [],
  };

  let exitCode: number = EXIT.ok;
  let opening: Promise<Close> | undefined;
  let starting: Promise<void> | undefined;
  let started = false;
  let logWritten = false;
  let aborting = false;
  let cleaning: Promise<void> | undefined;
  let timer: NodeJS.Timeout | undefined;
  let handlers: Array<[string, () => void]> = [];

  const writeLog = (extra?: { error: string }) => {
    try {
      fs.mkdirSync(path.dirname(outFile), { recursive: true });
      fs.writeFileSync(outFile, `${JSON.stringify({ ...result, ...extra }, null, 2)}\n`);
      log(`wrote ${outFile}`);
      return true;
    } catch (error) {
      console.error(`Cannot write the log ${outFile}: ${(error as Error).message}`);
      return false;
    }
  };

  // A signal can come while the browser opens or while the reader starts, so wait for both before the stop and the
  // close.
  const cleanup = () => {
    cleaning ??= (async () => {
      clearTimeout(timer);
      const close = await opening?.catch(() => undefined);
      const readerStarted = await starting?.then(() => true).catch(() => false);
      if (readerStarted) {
        await reader.stop().catch((error: unknown) => console.error('stop failed', (error as Error).message));
        log(`${name} stopped`);
      }
      if (close) {
        await close().catch((error: unknown) => console.error('close failed', (error as Error).message));
        log('browser closed');
      }
      for (const [signal, handler] of handlers) host.signals.off(signal, handler);
    })();
    return cleaning;
  };

  // The run loop goes on until the reader stops. Its error then is a result of the abort, so it stays silent.
  const abort = async (reason: string, code: number) => {
    if (aborting) return;
    aborting = true;
    exitCode = code;
    log(`abort: ${reason}`);
    if (started && !logWritten) writeLog({ error: `aborted: ${reason}` });
    await cleanup();
    host.exit(code);
  };
  handlers = Object.entries(SIGNAL_EXIT).map(([signal, code]) => {
    const handler = () => abort(signal, code);
    host.signals.on(signal, handler);
    return [signal, handler];
  });
  // Guidepup adds its own signal handler on the start. It kills the reader while the stop of the abort waits for
  // the last capture, and that capture then polls a dead VoiceOver for about 30 seconds. So keep only the abort.
  const dropReaderSignalHandlers = () => {
    for (const [signal, handler] of handlers) {
      for (const listener of host.signals.listeners(signal)) {
        if (listener !== handler) host.signals.off(signal, listener as () => void);
      }
    }
  };
  timer = setTimeout(() => abort(`timeout after ${timeout} seconds`, EXIT.error), timeout * 1000);

  const step = async (token: string, mode: SeekCapture = SEEK_CAPTURE.full): Promise<ReaderEntry> => {
    await reader.clearSpokenPhraseLog();
    const commandOptions = { capture: toCapture(mode) };
    const begin = Date.now();
    if (token.startsWith(`${prefix}+`)) {
      const command = token.slice(prefix.length + 1);
      const readerCommand = commands[command];
      if (readerCommand) await readerCommand(commandOptions);
      else if (options.performKeys) await options.performKeys(reader.keyboardCommands[command], commandOptions);
      else await reader.perform(reader.keyboardCommands[command], commandOptions);
    } else {
      await reader.press(token, commandOptions);
    }
    const ms = Date.now() - begin;
    const spokenPhraseLog = await reader.spokenPhraseLog();
    const itemText = await reader.itemText().catch(() => '');
    const raw = options.rawPhrase ? await options.rawPhrase() : undefined;
    log(formatKeyLine({ token, spokenPhraseLog }));
    return { key: token, spokenPhraseLog, ...(raw !== undefined && { raw }), itemText, ms };
  };

  // The spoken phrase log can drop a phrase, so the item text is the fallback.
  const isFocusTarget = ({ spokenPhraseLog, itemText }: ReaderEntry) =>
    [...spokenPhraseLog.map((phrase) => stripPrefixes(phrase, options.focusPrefixes ?? [])), itemText].some((text) =>
      focus!.test(text),
    );

  const runAll = async () => {
    const served = await checkUrl(url);
    if (!served.ok) throw new ExitError(served.text, EXIT.unavailable);
    const selectorBrowsers: string[] = options.focusSelectorBrowsers ?? [BROWSER.chrome];
    if (focusSelector && !selectorBrowsers.includes(browser)) {
      log(`--focus-selector works in ${selectorBrowsers.join(' and ')} only. ${browser} ignores it.`);
    }

    log(`page ${url}`);
    opening = options.open(browser, url, focusSelector);
    await opening;
    if (aborting) return;
    starting = options.start();
    await starting;
    started = true;
    dropReaderSignalHandlers();
    if (aborting) return;
    result.readerVersion = reader.version;
    log(`${name} ${reader.version} started, seek capture ${parsed.seekCapture}`);

    // Guidepup has the reader commands only after the start.
    for (const { key } of steps) {
      const command = key.startsWith(`${prefix}+`) ? key.slice(prefix.length + 1) : undefined;
      if (command !== undefined && !commands[command] && !reader.keyboardCommands[command]) {
        throw new ExitError(`Unknown ${name} command ${key}`, EXIT.usage);
      }
    }

    await options.activate(browser);
    await delay(options.settleMs ?? 2000);
    log(`front: ${JSON.stringify(await reader.spokenPhraseLog())}`);
    await reader.clearSpokenPhraseLog();

    if (focus) {
      const seek = parsed.seekCapture;
      let first: ReaderEntry | undefined;
      let tabs = 0;
      // The first Tab uses full capture. A target at the first stop then needs no second landing, because a
      // Shift+Tab from it leaves the page, for example to the Safari tab bar.
      while (tabs < maxTabs && !first) {
        const entry = await step('Tab', tabs === 0 ? SEEK_CAPTURE.full : seek);
        tabs += 1;
        if (isFocusTarget(entry)) first = entry;
        else result.setup.push(entry);
      }
      if (!first) throw new ExitError(`No phrase matched ${focus} after ${maxTabs} Tab presses`, EXIT.noFocus);
      if (tabs > 1 && seek === SEEK_CAPTURE.initial) {
        // Land on the target again with full capture, so step 1 has every phrase.
        result.setup.push(first, await step('Shift+Tab', SEEK_CAPTURE.initial));
        first = await step('Tab');
        if (!isFocusTarget(first)) log(`warning: the second Tab did not match ${focus}`);
      }
      result.steps.push(first);
    }

    for (const { key, say, expect } of steps) {
      result.steps.push({
        ...(say !== undefined && { say }),
        ...(expect !== undefined && { expect }),
        ...(await step(key)),
      });
    }
    if (aborting) return;

    logWritten = writeLog();
    if (!logWritten) exitCode = EXIT.error;
    console.table(
      result.steps.map(({ key, spokenPhraseLog, raw, itemText, ms }) => ({
        key,
        spokenPhraseLog: spokenPhraseLog.map((phrase) => JSON.stringify(phrase)).join(' | '),
        ...(raw !== undefined && { raw: JSON.stringify(raw) }),
        itemText: JSON.stringify(itemText),
        ms,
      })),
    );
    console.log(`log: ${outFile}`);
  };

  try {
    await runAll();
  } catch (error) {
    if (!aborting) {
      if (error instanceof ExitError) console.error(error.message);
      else console.error(error);
      exitCode = error instanceof ExitError ? error.code : EXIT.error;
      if (started) writeLog({ error: (error as Error).message });
    }
  } finally {
    await cleanup();
  }
  return exitCode;
}
