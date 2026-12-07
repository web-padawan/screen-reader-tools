// Guidepup folds runs of whitespace into one space, so each step also has `raw`: the last VoiceOver phrase with its
// line breaks.
// Requires the macOS setup of README.md.
import { MacOSApplications, macOSQuit } from '@guidepup/guidepup';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BROWSER, EXIT, FOCUS_STATE } from './protocol.ts';
import { delay, ExitError, log, openBrowser, runSteps } from './run-loop.ts';
import { focusExpression } from './util.ts';
import { appleScript, voiceOverProfile } from './voiceover-profile.ts';

const run = promisify(execFile);

const isRunning = async (app: string) => {
  const { stdout } = await run('pgrep', ['-x', app]).catch(() => ({ stdout: '' }));
  return stdout.trim() !== '';
};

const LOAD_MS = 3000;

/**
 * Focuses the element of the selector in the Safari window, then presses Shift+Tab, so that the next Tab lands on
 * the element. If the element takes no focus, the page reloads, so the Tab loop starts at the page start.
 * @param selector A CSS selector, or XPath if it starts with `/` or `(`.
 */
async function focusBeforeSafari(windowId: number, selector: string) {
  const tab = `current tab of window id ${windowId}`;
  let stdout: string;
  try {
    ({ stdout } = await appleScript(
      `on run argv\ntell application "Safari" to do JavaScript (item 1 of argv) in ${tab}\nend run`,
      focusExpression(selector),
    ));
  } catch (error) {
    if (/JavaScript from Apple Events/iu.test((error as { stderr?: string }).stderr ?? '')) {
      throw new ExitError(
        'Safari blocks JavaScript from Apple Events, so --focus-selector cannot run. README: macOS setup, step 7.',
        EXIT.error,
      );
    }
    throw error;
  }
  const state = stdout.trim();
  if (state === FOCUS_STATE.none) throw new ExitError(`No element matches ${selector}`, EXIT.noFocus);
  if (state === FOCUS_STATE.focused) {
    // A real key, so that Safari moves the focus as on a Tab press. Safari must be in front for it.
    await appleScript(
      `tell application "Safari" to activate\ntell application "System Events" to key code 48 using {shift down}`,
    );
    log(`pre-focus: Shift+Tab from ${selector}`);
    return;
  }
  await appleScript(`tell application "Safari" to do JavaScript "location.reload()" in ${tab}`);
  await delay(LOAD_MS);
  log(`pre-focus: ${selector} took no focus, the Tab loop starts at the page start`);
}

process.exitCode = await runSteps({
  ...voiceOverProfile,
  script: 'src/voiceover.ts',
  async open(browser, url, focusSelector) {
    if (browser === BROWSER.chrome) {
      const { close } = await openBrowser(BROWSER.chrome, url, {
        args: ['--force-renderer-accessibility'],
        focusSelector,
      });
      return close;
    }
    const safariWasRunning = await isRunning('Safari');
    // A new window has one tab. A new tab in a window of the user adds Tab stops to the tab bar on each run.
    const script = `tell application "Safari"
      make new document with properties {URL:${JSON.stringify(url)}}
      return id of front window
    end tell`;
    const { stdout } = await appleScript(script);
    const windowId = Number(stdout.trim());
    const close = safariWasRunning
      ? async () => {
          await appleScript(`tell application "Safari" to close (every window whose id is ${windowId})`);
        }
      : () => macOSQuit(MacOSApplications.Safari);
    await delay(LOAD_MS);
    if (focusSelector) {
      try {
        await focusBeforeSafari(windowId, focusSelector);
      } catch (error) {
        await close().catch(() => undefined);
        throw error;
      }
    }
    return close;
  },
});
