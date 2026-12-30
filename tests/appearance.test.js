import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ACCENT_COLORS,
  DEFAULT_FONT_SIZE,
  FONT_SIZES,
  normalizeFontSize,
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

test('界面字号在设置选择和本机存储之间保持一致，清空或损坏时回到默认档', () => {
  assert.equal(DEFAULT_FONT_SIZE, 14);
  assert.deepEqual(FONT_SIZES, [13, 14, 15, 16, 17]);
  for (const size of FONT_SIZES) {
    assert.equal(normalizeFontSize(size), size);
    assert.equal(normalizeFontSize(String(size)), size);
  }
  for (const bad of [undefined, null, '', '17px', '12', 18, 15.5, NaN, {}, [17]]) {
    assert.equal(normalizeFontSize(bad), DEFAULT_FONT_SIZE);
  }
});

test('saved accents survive reload and invalid or removed preferences reset to defaults', () => {
  assert.equal(ACCENT_COLORS.length, 5);
  for (const { value } of ACCENT_COLORS) assert.equal(normalizeAccent(value), value);
  for (const bad of [null, undefined, 'unsupported', '', {}]) {
    assert.equal(normalizeAppearance(bad), 'system');
    assert.equal(normalizeAccent(bad), 'blue');
  }
});
