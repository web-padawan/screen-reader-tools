// Opens a page in the real Safari through AppleScript, for the VoiceOver script.
import { MacOSApplications, macOSQuit } from '@guidepup/guidepup';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { EXIT, FOCUS_STATE } from './protocol.ts';
import { type Close, delay, ExitError, log } from './run-loop.ts';
import { focusExpression } from './util.ts';
import { appleScript } from './voiceover-profile.ts';

const run = promisify(execFile);

const LOAD_MS = 3000;

const isBlocked = (error: unknown) =>
  /JavaScript from Apple Events/iu.test((error as { stderr?: string }).stderr ?? '');

const isRunning = async (app: string) => {
  const { stdout } = await run('pgrep', ['-x', app]).catch(() => ({ stdout: '' }));
  return stdout.trim() !== '';
};

/** Runs the expression in the tab and returns its result. */
const doJavaScript = async (tab: string, expression: string) => {
  const script = `on run argv\ntell application "Safari" to do JavaScript (item 1 of argv) in ${tab}\nend run`;
  const { stdout } = await appleScript(script, expression);
  return stdout.trim();
};

/**
 * Focuses the element of the selector, then presses Shift+Tab, so that the next Tab lands on the element. If the
 * element takes no focus, the page reloads, so the Tab loop starts at the page start.
 * @param selector A CSS selector, or XPath if it starts with `/` or `(`.
 */
async function focusBefore(tab: string, selector: string) {
  let state: string;
  try {
    state = await doJavaScript(tab, focusExpression(selector));
  } catch (error) {
    if (isBlocked(error)) {
      throw new ExitError(
        'Safari blocks JavaScript from Apple Events, so --focus-selector cannot run. README: macOS setup, step 7.',
        EXIT.error,
      );
    }
    throw error;
  }
  if (state === FOCUS_STATE.none) throw new ExitError(`No element matches ${selector}`, EXIT.noFocus);
  if (state === FOCUS_STATE.focused) {
    // A real key, so that Safari moves the focus as on a Tab press. Safari must be in front for it.
    await appleScript(
      `tell application "Safari" to activate\ntell application "System Events" to key code 48 using {shift down}`,
    );
    log(`pre-focus: Shift+Tab from ${selector}`);
    return;
  }
  await doJavaScript(tab, 'location.reload()');
  await delay(LOAD_MS);
  log(`pre-focus: ${selector} took no focus, the Tab loop starts at the page start`);
}

/**
 * Opens the page in a new window of the real Safari.
 * @param focusSelector With it, the first Tab of the run lands on that element.
 * @return A function that closes the window, or quits Safari if Safari was not running.
 */
export async function openSafari(url: string, focusSelector?: string): Promise<Close> {
  const safariWasRunning = await isRunning('Safari');
  // A new window has one tab. A new tab in a window of the user adds Tab stops to the tab bar on each run.
  const { stdout } = await appleScript(`tell application "Safari"
    make new document with properties {URL:${JSON.stringify(url)}}
    return id of front window
  end tell`);
  const windowId = Number(stdout.trim());
  const close = safariWasRunning
    ? async () => {
        await appleScript(`tell application "Safari" to close (every window whose id is ${windowId})`);
      }
    : () => macOSQuit(MacOSApplications.Safari);
  const tab = `current tab of window id ${windowId}`;
  await delay(LOAD_MS);
  if (!focusSelector) return close;
  try {
    await focusBefore(tab, focusSelector);
  } catch (error) {
    await close().catch(() => undefined);
    throw error;
  }
  return close;
}
