import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatKeyLine, type KeyLine, parseKeyLine } from '../src/protocol.ts';

describe('formatKeyLine', () => {
  it('gives a line that parseKeyLine reads back', () => {
    const lines: KeyLine[] = [
      { token: 'Tab', phrases: ['Size', 'list box'] },
      { token: 'VO+describeItemWithKeyboardFocus', phrases: [] },
      { token: 'Shift+Tab', phrases: ['a: b', '"quoted"'] },
    ];
    for (const line of lines) assert.deepEqual(parseKeyLine(`1.5s ${formatKeyLine(line)}`), line);
  });

  it('writes the token and the JSON array of the phrases', () => {
    assert.equal(formatKeyLine({ token: 'Tab', phrases: ['Size'] }), 'Tab: ["Size"]');
  });
});
