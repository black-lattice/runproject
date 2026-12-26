import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ACCENT_COLORS,
  APPEARANCE_STORAGE_KEY,
  isDarkAppearance,
  normalizeAccent,
  normalizeAppearance,
  readAppearance,
} from '../src/utils/appearance.js';

test('system appearance follows the OS while explicit choices stay fixed', () => {
  for (const dark of [true, false]) {
    assert.equal(isDarkAppearance('system', dark), dark);
    assert.equal(isDarkAppearance('light', dark), false);
    assert.equal(isDarkAppearance('dark', dark), true);
  }
  assert.equal(
    readAppearance({ getItem: (key) => (key === APPEARANCE_STORAGE_KEY ? 'dark' : null) }),
    'dark',
  );
  assert.equal(
    readAppearance({
      getItem() {
        throw new Error('unavailable');
      },
    }),
    'system',
  );
});

test('saved accents survive reload and invalid or removed preferences reset to defaults', () => {
  assert.equal(ACCENT_COLORS.length, 5);
  for (const { value } of ACCENT_COLORS) assert.equal(normalizeAccent(value), value);
  for (const bad of [null, undefined, 'unsupported', '', {}]) {
    assert.equal(normalizeAppearance(bad), 'system');
    assert.equal(normalizeAccent(bad), 'blue');
  }
});
