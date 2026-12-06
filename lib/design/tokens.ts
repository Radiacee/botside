/**
 * The colour tokens of the design language ("Tokens" in the Milestone 3 plan). `app/globals.css`
 * mirrors them under `@theme` as `--color-<name>`, and a test keeps the two equal.
 */
export const TOKENS = {
  paper: '#f6f4ee',
  'paper-2': '#ece8dd',
  'paper-3': '#e2ddcf',
  ink: '#16150f',
  'ink-2': '#4a473d',
  'ink-3': '#6b675a',
  rule: '#d8d3c4',
  'rule-strong': '#8f8a78',
  signal: '#3ddc84',
  'signal-ink': '#0b6b3a',
  'signal-wash': '#ddeee2',
  'warn-ink': '#8a5200',
  'warn-wash': '#f6e7c8',
  'fail-ink': '#a3260f',
  'fail-wash': '#f8ddd6',
  bot: '#0e0f0c',
  'bot-2': '#1a1b16',
  'bot-rule': '#2a2b25',
  'bot-fg': '#e6e3d8',
  'bot-dim': '#9a978a',
  'bot-warn': '#f2b544',
  'bot-fail': '#ff8a75',
  'code-soft': '#c9e8d4',
  'code-punct': '#b8b5a8',
} as const satisfies Record<string, string>;

export type TokenName = keyof typeof TOKENS;

/**
 * Every foreground and background pair the interface uses, with the WCAG contrast it must
 * keep: 4.5 for text, 3 for the control border. `ink-3` on `paper-3` is below 4.5 and is
 * never used.
 */
export const CONTRAST_PAIRS: readonly [TokenName, TokenName, number][] = [
  ['ink', 'paper', 4.5],
  ['ink-2', 'paper', 4.5],
  ['ink-2', 'paper-2', 4.5],
  ['ink-2', 'paper-3', 4.5],
  ['ink-3', 'paper', 4.5],
  ['ink-3', 'paper-2', 4.5],
  ['signal-ink', 'paper', 4.5],
  ['signal-ink', 'paper-2', 4.5],
  ['signal-ink', 'signal-wash', 4.5],
  ['warn-ink', 'paper', 4.5],
  ['warn-ink', 'warn-wash', 4.5],
  ['fail-ink', 'paper', 4.5],
  ['fail-ink', 'fail-wash', 4.5],
  ['paper', 'signal-ink', 4.5],
  ['paper', 'ink', 4.5],
  ['ink', 'paper-2', 4.5],
  ['ink', 'signal-wash', 4.5],
  ['ink', 'warn-wash', 4.5],
  ['ink', 'fail-wash', 4.5],
  ['bot-fg', 'bot', 4.5],
  ['bot-fg', 'bot-2', 4.5],
  ['bot-dim', 'bot', 4.5],
  ['bot-dim', 'bot-2', 4.5],
  ['signal', 'bot', 4.5],
  ['signal', 'bot-2', 4.5],
  ['bot-warn', 'bot', 4.5],
  ['bot-warn', 'bot-2', 4.5],
  ['bot-fail', 'bot', 4.5],
  ['bot-fail', 'bot-2', 4.5],
  ['code-soft', 'bot', 4.5],
  ['code-punct', 'bot', 4.5],
  ['rule-strong', 'paper', 3],
];

/** The WCAG 2 contrast ratio of two `#rrggbb` colours, from 1 to 21. */
export function contrastRatio(foreground: string, background: string): number {
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// WCAG 2 relative luminance.
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
