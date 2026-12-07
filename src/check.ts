// Uses Node built-ins only, so it runs before `npm ci`.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { CHECK_EXIT, CHECK_LEVEL, type CheckLevel, READER } from './protocol.ts';
import { checkUrl, normalizeUrl, programPaths } from './util.ts';

const root = path.resolve(import.meta.dirname, '..');
const README = path.join(root, 'README.md');
const READERS: Record<string, { platform: NodeJS.Platform; os: string }> = {
  [READER.voiceover]: { platform: 'darwin', os: 'macOS' },
  [READER.nvda]: { platform: 'win32', os: 'Windows' },
};

const usage = 'Usage: node src/check.ts voiceover|nvda [--url <url>]';
let args: { url?: string | undefined };
let positionals: string[];
try {
  ({ values: args, positionals } = parseArgs({ allowPositionals: true, options: { url: { type: 'string' } } }));
} catch (error) {
  console.error(`${(error as Error).message}\n${usage}`);
  process.exit(CHECK_EXIT.usage);
}
const readerName = positionals[0] ?? '';
const reader = READERS[readerName];
if (!reader || positionals.length !== 1) {
  console.error(usage);
  process.exit(CHECK_EXIT.usage);
}

const results: Array<{ level: CheckLevel; text: string; fix?: string }> = [];
const ok = (text: string) => results.push({ level: CHECK_LEVEL.ok, text });
const warn = (text: string, fix: string) => results.push({ level: CHECK_LEVEL.warn, text, fix });
const fail = (text: string, fix: string) => results.push({ level: CHECK_LEVEL.fail, text, fix });

/** Runs a command and returns its output, or undefined if it fails. */
const output = (command: string, commandArgs: string[]) => {
  try {
    return execFileSync(command, commandArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return undefined;
  }
};

const cachePath =
  process.env.GUIDEPUP_SCREEN_READERS_PATH ??
  (reader.platform === 'win32'
    ? path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'guidepup')
    : path.join(os.homedir(), 'Library', 'Caches', 'guidepup'));

if (process.platform === reader.platform) ok(`platform ${reader.os}`);
else fail(`${readerName} runs on ${reader.os} only. This is ${process.platform}.`, 'Use a machine with that OS.');

// Resolves like the reader scripts do, so a package that npm hoisted to a parent node_modules counts.
const missing = ['@guidepup/guidepup', 'playwright'].filter((name) => {
  try {
    import.meta.resolve(name);
    return false;
  } catch {
    return true;
  }
});
if (missing.length) {
  fail(`${missing.join(' and ')} missing in ${root}`, `Run: npm ci --prefix "${root}". README: Install.`);
} else {
  ok('Node modules installed');
}
const guidepupDir = missing.includes('@guidepup/guidepup')
  ? undefined
  : path.dirname(fileURLToPath(import.meta.resolve('@guidepup/guidepup/package.json')));

/** A reader asset of the Guidepup manifest. */
interface Asset {
  version: string;
  platformVersion?: string;
  asset?: string;
}

// Guidepup runs only the reader assets of its manifest, so a Guidepup update can need a new install. The install
// reads the manifest of the Guidepup in its working folder, so the fix names the folder above node_modules.
const assetsOf = (id: string, dir: string): Asset[] => {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as {
    screenReaders: Array<{ id: string; assets: Asset[] }>;
  };
  return manifest.screenReaders.find((item) => item.id === id)?.assets ?? [];
};
const projectOf = (dir: string) => path.resolve(dir, '..', '..', '..');

if (process.platform === 'darwin' && readerName === READER.voiceover) {
  if (output('defaults', ['read', 'com.apple.VoiceOver4/default', 'SCREnableAppleScript']) === '1') {
    ok('VoiceOver AppleScript control on');
  } else {
    fail('VoiceOver AppleScript control off', 'README: macOS setup, steps 2 and 4.');
  }

  if (guidepupDir) {
    const darwin = os.release().split('.', 1)[0];
    const asset = assetsOf(READER.voiceover, guidepupDir).find(({ platformVersion }) => platformVersion === darwin);
    if (!asset?.platformVersion || !asset.asset) {
      fail(`Guidepup has no VoiceOver profile for Darwin ${darwin}`, 'Use a macOS version that Guidepup supports.');
    } else if (fs.existsSync(path.join(cachePath, 'voiceover', asset.platformVersion, asset.version, asset.asset))) {
      ok(`Guidepup VoiceOver profile ${asset.version} in ${cachePath}`);
    } else {
      fail(
        `No Guidepup VoiceOver profile ${asset.version} in ${cachePath}`,
        `README: macOS setup, step 5. Run it in ${projectOf(guidepupDir)}.`,
      );
    }
  }

  // Guidepup links its profile into this folder. Without Full Disk Access the start fails with EPERM.
  const container = path.join(os.homedir(), 'Library', 'Group Containers', 'group.com.apple.VoiceOver');
  try {
    fs.readdirSync(container);
    ok('VoiceOver group container readable');
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === 'ENOENT') warn(`No ${container}`, 'Start VoiceOver once by hand, then turn it off.');
    else fail(`Cannot read ${container}: ${code}`, 'README: macOS setup, step 3 (Full Disk Access).');
  }

  if (output('pgrep', ['-x', 'VoiceOver'])) warn('VoiceOver is on', 'The run stops it. Turn it off to keep it.');
  else ok('VoiceOver off');

  if (output('defaults', ['read', 'com.apple.Safari', 'AllowJavaScriptFromAppleEvents']) === '1') {
    ok('Safari JavaScript from Apple Events on');
  } else {
    warn(
      'Safari JavaScript from Apple Events off',
      'Needed for --focus-selector in Safari. README: macOS setup, step 7.',
    );
  }

  if (fs.existsSync('/Applications/Google Chrome.app')) ok('Google Chrome installed');
  else warn('No Google Chrome', 'Install it for --browser chrome and for probe.ts.');
}

if (process.platform === 'win32' && readerName === READER.nvda) {
  if (guidepupDir) {
    const { version } = assetsOf(READER.nvda, guidepupDir)[0]!;
    if (fs.existsSync(path.join(cachePath, 'nvda', 'all', version, 'extracted', 'nvda.exe'))) {
      ok(`Guidepup NVDA ${version} in ${cachePath}`);
    } else {
      fail(
        `No Guidepup NVDA ${version} in ${cachePath}`,
        `README: Windows setup, step 1. Run it in ${projectOf(guidepupDir)}.`,
      );
    }
  }

  const find = (...parts: string[]) => programPaths(parts).find((file) => fs.existsSync(file));
  if (find('Google', 'Chrome', 'Application', 'chrome.exe')) ok('Google Chrome installed');
  else warn('No Google Chrome', 'Install it for --browser chrome.');
  if (find('Mozilla Firefox', 'firefox.exe')) ok('Firefox installed');
  else warn('No Firefox', 'Install it for --browser firefox.');
}

if (args.url) {
  const { ok: served, answered, text } = await checkUrl(normalizeUrl(args.url));
  if (served) ok(text);
  else if (answered) fail(text, 'Check the path. The dev server serves other pages.');
  else fail(text, 'Start the dev server, or fix the host and the port.');
}

for (const { level, text, fix } of results) {
  console.log(`${level.padEnd(4)} ${text}${fix ? `\n     Fix: ${fix}` : ''}`);
}
if (results.some(({ level }) => level === CHECK_LEVEL.fail)) {
  console.log(`\nSetup steps: ${README}`);
  process.exitCode = CHECK_EXIT.fail;
}
