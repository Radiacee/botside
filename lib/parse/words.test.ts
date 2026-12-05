import { describe, expect, it } from 'vitest';
import { countWords } from './words';

describe('countWords', () => {
  it.each<[string, number]>([
    ['', 0],
    ['   ', 0],
    ['One two  three\nfour', 4],
    ['Home | Shop — e-mail', 5],
    ['한국어 텍스트', 2],
    ['東京は日本の首都です。', 10],
    ['「日本」と（株）', 4],
    ['iPhoneを買いました', 7],
    ['東京2026年', 4],
    ['日本 English 中文', 5],
    ['ｈｅｌｌｏ世界', 3],
  ])('counts %j as %i words', (text, expected) => {
    expect(countWords(text)).toBe(expected);
  });

  it('counts an ideograph outside the Basic Multilingual Plane once', () => {
    expect(countWords(String.fromCodePoint(0x20000, 0x20001))).toBe(2);
  });

  it('splits on any whitespace, the ideographic space included', () => {
    const space = String.fromCharCode(0x3000);
    // Separated, `!` is a token of its own; inside the token it would not count.
    expect(countWords(`日本${space}!`)).toBe(3);
    expect(countWords(`one${space}two`)).toBe(2);
  });
});
