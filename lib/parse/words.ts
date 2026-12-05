// Chinese and Japanese, written without spaces between words.
const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}';
const HAS_CJK = new RegExp(`[${CJK}]`, 'u');
const IS_CJK = new RegExp(`^[${CJK}]$`, 'u');
const IS_SPACE = /^\s$/u;
const IS_LETTER_OR_DIGIT = /^[\p{L}\p{N}]$/u;

// What a character is to the count.
const SPACE = 0;
const OTHER = 1;
const LETTER_OR_DIGIT = 2;
const IDEOGRAPH = 3; // a Chinese or Japanese ideograph or kana

/**
 * The number of words in `text`: its whitespace-separated tokens, except that in a token
 * with Chinese or Japanese characters each ideograph or kana is a word, and so is each
 * run of other letters or digits between them, while punctuation such as 「」 and 。 is
 * not. One linear pass: `Intl.Segmenter` finds dictionary words instead, but it takes up
 * to 0.65 s on 2 MB and counts English differently.
 */
export function countWords(text: string): number {
  if (!HAS_CJK.test(text)) {
    const trimmed = text.trim();
    return trimmed === '' ? 0 : trimmed.split(/\s+/).length;
  }
  const kinds = new Map<number, number>();
  let words = 0;
  // The current token: its ideographs, its finished runs of other characters that hold a
  // letter or digit, and the run in progress.
  let inToken = false;
  let ideographs = 0;
  let wordRuns = 0;
  let inRun = false;
  let runHasWord = false;
  // The end of the text ends the last token, like a space.
  for (let i = 0; i <= text.length; i++) {
    let code = i < text.length ? text.charCodeAt(i) : 0x20;
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const low = text.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = 0x10000 + (code - 0xd800) * 0x400 + (low - 0xdc00);
        i++;
      }
    }
    const kind = kindOf(code, kinds);
    if (kind === SPACE) {
      if (inRun && runHasWord) wordRuns++;
      if (inToken) words += ideographs > 0 ? ideographs + wordRuns : 1;
      inToken = false;
      ideographs = 0;
      wordRuns = 0;
      inRun = false;
      runHasWord = false;
    } else if (kind === IDEOGRAPH) {
      if (inRun && runHasWord) wordRuns++;
      inToken = true;
      ideographs++;
      inRun = false;
      runHasWord = false;
    } else {
      inToken = true;
      inRun = true;
      if (kind === LETTER_OR_DIGIT) runHasWord = true;
    }
  }
  return words;
}

// Classifies a code point; regular expressions decide outside ASCII, once per code point.
function kindOf(code: number, cache: Map<number, number>): number {
  if (code < 0x80) {
    if (code === 0x20 || (code >= 0x09 && code <= 0x0d)) return SPACE;
    const lower = code | 0x20;
    return (code >= 0x30 && code <= 0x39) || (lower >= 0x61 && lower <= 0x7a)
      ? LETTER_OR_DIGIT
      : OTHER;
  }
  let kind = cache.get(code);
  if (kind === undefined) {
    const char = String.fromCodePoint(code);
    if (IS_CJK.test(char)) kind = IDEOGRAPH;
    else if (IS_SPACE.test(char)) kind = SPACE;
    else if (IS_LETTER_OR_DIGIT.test(char)) kind = LETTER_OR_DIGIT;
    else kind = OTHER;
    cache.set(code, kind);
  }
  return kind;
}
