import { describe, expect, it } from 'vitest';
import { CONTRAST_PAIRS, TOKENS, contrastRatio } from './tokens';

describe('contrastRatio', () => {
  it('is 21 for black on white and 1 for a colour on itself', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 10);
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 10);
    expect(contrastRatio(TOKENS.signal, TOKENS.signal)).toBe(1);
  });
});

describe('TOKENS', () => {
  it('holds lower-case six-digit hex values', () => {
    for (const [name, value] of Object.entries(TOKENS)) {
      expect(value, name).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('pins the page background and the accent', () => {
    expect(TOKENS.paper).toBe('#f6f4ee');
    expect(TOKENS.ink).toBe('#16150f');
    expect(TOKENS['signal-ink']).toBe('#0b6b3a');
  });
});

describe('CONTRAST_PAIRS', () => {
  it.each(
    CONTRAST_PAIRS.map(
      ([fg, bg, min]) => [`${fg} on ${bg}`, fg, bg, min] as const,
    ),
  )('%s meets its minimum', (_name, foreground, background, minimum) => {
    expect(
      contrastRatio(TOKENS[foreground], TOKENS[background]),
    ).toBeGreaterThanOrEqual(minimum);
  });

  it('holds the 31 text pairs at 4.5 and rule-strong on paper at 3', () => {
    expect(CONTRAST_PAIRS).toHaveLength(32);
    expect(CONTRAST_PAIRS.filter(([, , min]) => min === 4.5)).toHaveLength(31);
    expect(CONTRAST_PAIRS.filter(([, , min]) => min === 3)).toEqual([
      ['rule-strong', 'paper', 3],
    ]);
  });

  it('leaves out ink-3 on paper-3, which is below 4.5', () => {
    expect(contrastRatio(TOKENS['ink-3'], TOKENS['paper-3'])).toBeLessThan(4.5);
    expect(
      CONTRAST_PAIRS.some(([fg, bg]) => fg === 'ink-3' && bg === 'paper-3'),
    ).toBe(false);
  });
});
