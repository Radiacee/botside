import { describe, expect, it } from 'vitest';
import { genericFixContext } from '@/lib/fixes/generic-context';
import { FIXES } from '@/lib/fixes/registry';
import { PLATFORMS } from '@/lib/ids';
import type { Snippet } from '@/lib/types';
import { HOSTILE } from '@/test/helpers/fix-context';
import { parseInstructions } from './instructions';
import type { Inline } from './view-types';

const SNIPPET_LANGS: readonly Snippet['lang'][] = [
  'liquid',
  'php',
  'json',
  'html',
  'tsx',
  'txt',
  'md',
];

const FENCE = '```';

describe('parseInstructions', () => {
  it('reads numbered steps with code spans', () => {
    expect(parseInstructions('1. Open `robots.txt`.\n2. Save it.\n')).toEqual({
      steps: [
        [
          { kind: 'text', text: 'Open ' },
          { kind: 'code', text: 'robots.txt' },
          { kind: 'text', text: '.' },
        ],
        [{ kind: 'text', text: 'Save it.' }],
      ],
      blocks: [],
    });
  });

  it('joins a continuation line to its step with one space', () => {
    expect(
      parseInstructions('1. Open the file\n   in your editor.\n2. Save it.\n')
        .steps[0],
    ).toEqual([{ kind: 'text', text: 'Open the file in your editor.' }]);
  });

  it('reads the fenced blocks after the list, with their language', () => {
    const markdown = `1. Add this.\n2. Save it.\n\n${FENCE}txt\nUser-agent: *\nAllow: /\n${FENCE}\n\n${FENCE}liquid\n{{ x }}\n${FENCE}\n`;
    expect(parseInstructions(markdown).blocks).toEqual([
      { lang: 'txt', code: 'User-agent: *\nAllow: /\n' },
      { lang: 'liquid', code: '{{ x }}\n' },
    ]);
  });

  it('reads an unknown fence language as txt', () => {
    expect(
      parseInstructions(`1. A.\n2. B.\n\n${FENCE}yaml\nkey: value\n${FENCE}\n`)
        .blocks,
    ).toEqual([{ lang: 'txt', code: 'key: value\n' }]);
  });

  it('keeps three backticks inside a four-backtick fence', () => {
    const markdown = `1. A.\n2. B.\n\n\`${FENCE}txt\n${FENCE}\ninside\n\`${FENCE}\n`;
    expect(parseInstructions(markdown).blocks).toEqual([
      { lang: 'txt', code: `${FENCE}\ninside\n` },
    ]);
  });

  it('keeps the rest of an unclosed fence as its code', () => {
    expect(parseInstructions(`1. A.\n\n${FENCE}json\n{}\n`).blocks).toEqual([
      { lang: 'json', code: '{}\n' },
    ]);
  });

  it('turns any other text into a plain step, so nothing is dropped', () => {
    expect(parseInstructions(HOSTILE)).toEqual({
      steps: [[{ kind: 'text', text: HOSTILE.replace(/\s+/g, ' ') }]],
      blocks: [],
    });
    expect(parseInstructions('1. A.\nloose line\n').steps).toEqual([
      [{ kind: 'text', text: 'A.' }],
      [{ kind: 'text', text: 'loose line' }],
    ]);
  });

  it('never throws', () => {
    for (const input of ['', '\n\n', '`', FENCE, '1.', '   x', '1. `a']) {
      expect(() => parseInstructions(input), input).not.toThrow();
    }
    expect(parseInstructions('1. `a').steps).toEqual([
      [{ kind: 'text', text: '`a' }],
    ]);
  });
});

describe('parseInstructions on the real fix kit', () => {
  const cases = FIXES.flatMap((fix) =>
    PLATFORMS.flatMap((platform) => {
      const snippet = fix.generate(genericFixContext(platform)).snippets[
        platform
      ];
      return snippet?.kind === 'instructions'
        ? [[fix.id, platform, snippet.code] as const]
        : [];
    }),
  );

  it('has instructions to read', () => {
    expect(cases.length).toBeGreaterThan(30);
  });

  it.each(cases)('%s on %s', (_id, _platform, markdown) => {
    const { steps, blocks } = parseInstructions(markdown);
    expect(steps.length).toBeGreaterThanOrEqual(2);
    expect(steps.length).toBeLessThanOrEqual(7);
    const parts: Inline[] = steps.flat();
    for (const part of parts.filter((p) => p.kind === 'text')) {
      expect(part.text).not.toMatch(/`|\*\*|__|\]\(/);
    }
    for (const block of blocks) {
      expect(SNIPPET_LANGS).toContain(block.lang);
    }
    const parsedWords = words(
      [
        ...steps.map((step) => step.map((part) => part.text).join('')),
        ...blocks.map((block) => block.code),
      ].join(' '),
    );
    expect(parsedWords).toEqual(markdownWords(markdown));
  });
});

/** The words of the Markdown without its structure: step numbers, backticks and fence lines. */
function markdownWords(markdown: string): string[] {
  let fence: string | null = null;
  const kept: string[] = [];
  for (const line of markdown.split('\n')) {
    const ticks = /^(`{3,})/.exec(line)?.[1];
    if (fence === null && ticks !== undefined) {
      fence = ticks;
    } else if (
      fence !== null &&
      /^`+$/.test(line) &&
      line.length >= fence.length
    ) {
      fence = null;
    } else if (fence !== null) {
      kept.push(line);
    } else {
      kept.push(line.replace(/^\d+\. /, '').replaceAll('`', ''));
    }
  }
  return words(kept.join(' '));
}

function words(text: string): string[] {
  return text.split(/\s+/).filter((word) => word !== '');
}
