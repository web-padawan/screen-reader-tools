import { MacOSKeyCodes, MacOSModifiers } from '@guidepup/guidepup';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import {
  envInteger,
  itemTextRetries,
  keyOf,
  pollConstants,
  setPollConstants,
  stablePolls,
  voiceOverProfile,
} from '../src/voiceover-profile.ts';

const require = createRequire(import.meta.url);
const { keyCodeCommands } = require('@guidepup/guidepup/lib/macOS/VoiceOver/keyCodeCommands.js') as {
  keyCodeCommands: Record<string, { keyCode: number | number[]; modifiers?: string[] }>;
};

test('the Guidepup phrase poll constants exist', () => {
  // A Guidepup update that renames them makes the stable-poll setting a silent no-op.
  assert.equal(typeof pollConstants.SPOKEN_PHRASES_RETRY_COUNT, 'number');
  assert.equal(typeof pollConstants.SPOKEN_PHRASES_POLL_INTERVAL, 'number');
  assert.equal(typeof pollConstants.MAX_SPOKEN_PHRASES_POLL_COUNT, 'number');
  assert.equal(typeof pollConstants.ITEM_TEXT_RETRY_COUNT, 'number');
});

test('setPollConstants sets the maximum poll count from the stable count and sets the item text retries', (t) => {
  const saved = { ...pollConstants };
  t.after(() => Object.assign(pollConstants, saved));
  setPollConstants();
  const stable = Math.min(Math.max(stablePolls, 1), 25);
  assert.equal(pollConstants.SPOKEN_PHRASES_RETRY_COUNT, stable);
  assert.equal(pollConstants.MAX_SPOKEN_PHRASES_POLL_COUNT, Math.max(stable * 4, 32));
  assert.equal(pollConstants.ITEM_TEXT_RETRY_COUNT, Math.max(itemTextRetries, 1));
});

test('the profile changes the constants module that the VoiceOver client reads', () => {
  const client = require.resolve('@guidepup/guidepup/lib/macOS/VoiceOver/VoiceOverClient.js');
  assert.ok(require.cache[client], 'the ESM import of @guidepup/guidepup loads the CommonJS client');
  const constants = require.resolve('@guidepup/guidepup/lib/macOS/VoiceOver/constants.js');
  assert.equal(require.cache[constants]!.exports, pollConstants);
});

test('envInteger reads an integer of 0 or more', () => {
  assert.equal(envInteger('N', 25, { N: '8' }), 8);
  assert.equal(envInteger('N', 25, { N: ' 0 ' }), 0);
  assert.equal(envInteger('N', 25, {}), 25);
  assert.equal(envInteger('N', 25, { N: '' }), 25);
  assert.equal(envInteger('N', 25, { N: '-1' }), 25);
  assert.equal(envInteger('N', 25, { N: '2.5' }), 25);
  assert.equal(envInteger('N', 25, { N: 'many' }), 25);
});

test('the profile has a settle time', () => {
  assert.equal(typeof voiceOverProfile.settleMs, 'number');
});

test('keyOf gives a key that presses the codes and modifiers of each VoiceOver command', () => {
  const { parseKey } = require('@guidepup/guidepup/lib/parseKey.js');
  assert.equal(keyOf(keyCodeCommands.describeItemWithKeyboardFocus!), 'Control+Option+F4');
  for (const [name, command] of Object.entries(keyCodeCommands)) {
    const { keyCode, modifiers = [] } = command;
    const parsed = parseKey(keyOf(command), MacOSModifiers, MacOSKeyCodes);
    assert.deepEqual(parsed, { keyCode: [keyCode].flat(), modifiers }, name);
  }
});

test('keyOf throws for a key code with no key name', () => {
  assert.throws(() => keyOf({ keyCode: 9999, modifiers: ['control'] }), /key code 9999/u);
});
