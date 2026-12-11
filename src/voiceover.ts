// Guidepup folds runs of whitespace into one space, so each step also has `raw`: the last VoiceOver phrase with its
// line breaks.
// Requires the macOS setup of README.md.
import { BROWSER } from './protocol.ts';
import { openBrowser, runSteps } from './run-loop.ts';
import { openSafari } from './safari.ts';
import { voiceOverProfile } from './voiceover-profile.ts';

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
    return openSafari(url, focusSelector);
  },
});
