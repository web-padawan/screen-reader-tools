import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLoaded } from '../src/safari.ts';

const page = { readyState: 'complete', href: 'http://localhost:8000/', origin: 2 };

test('isLoaded is true for a complete document of the page', () => {
  assert.equal(isLoaded(page), true);
});

test('isLoaded is false while the document loads', () => {
  assert.equal(isLoaded({ ...page, readyState: 'interactive' }), false);
});

test('isLoaded is false for the blank document of a new window', () => {
  assert.equal(isLoaded({ ...page, href: 'about:blank' }), false);
});

test('isLoaded is false for the document before a reload', () => {
  assert.equal(isLoaded(page, 2), false);
  assert.equal(isLoaded(page, 1), true);
});
