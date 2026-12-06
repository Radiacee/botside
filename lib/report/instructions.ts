import type { Inline, SnippetLang } from './view-types';

/** An instructions snippet, read: its steps as text and code parts, then its fenced blocks. */
export interface ParsedInstructions {
  steps: Inline[][];
  blocks: { lang: SnippetLang; code: string }[];
}

const LANGS: readonly SnippetLang[] = [
  'liquid',
  'php',
  'json',
  'html',
  'tsx',
  'txt',
  'md',
];
const FENCE = /^(`{3,})(.*)$/;
const STEP = /^\d+\.\s+(.*)$/;
const CONTINUATION = /^ {3}\S/;
const CODE_SPAN = /(`+)(?!`)(.*?[^`])\1(?!`)/g;

/**
 * Reads what `instructions()` in `lib/fixes/instructions.ts` writes: `N. step` lines, lines
 * indented by three spaces that continue the step before them, backtick code spans, and
 * fenced blocks (an unknown info string reads as `txt`; a fence closes at the next line of
 * only backticks, at least as many as opened it). Any other line outside a fence becomes a
 * plain-text step of its own, so no text is ever dropped. Never throws.
 */
export function parseInstructions(markdown: string): ParsedInstructions {
  const lines = markdown.split('\n');
  const steps: { text: string; plain: boolean }[] = [];
  const blocks: ParsedInstructions['blocks'] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const fence = FENCE.exec(line);
    if (fence !== null) {
      const [, ticks, info] = fence;
      let end = lines.findIndex(
        (candidate, at) =>
          at > index &&
          /^`+$/.test(candidate) &&
          candidate.length >= ticks.length,
      );
      if (end === -1) end = lines.length;
      const body = lines.slice(index + 1, end);
      // An unclosed fence ends at the end of the text, after its final newline.
      if (end === lines.length && body.at(-1) === '') body.pop();
      blocks.push({ lang: fenceLang(info), code: `${body.join('\n')}\n` });
      index = end;
      continue;
    }
    if (line.trim() === '') continue;
    const step = STEP.exec(line);
    const previous = steps.at(-1);
    if (step !== null) {
      steps.push({ text: step[1], plain: false });
    } else if (previous !== undefined && CONTINUATION.test(line)) {
      previous.text = `${previous.text} ${line.trim()}`;
    } else {
      steps.push({ text: line, plain: true });
    }
  }
  return {
    steps: steps.map(({ text, plain }) =>
      plain ? [textPart(text)] : inlineParts(text),
    ),
    blocks,
  };
}

function fenceLang(info: string): SnippetLang {
  const name = info.trim();
  return LANGS.find((lang) => lang === name) ?? 'txt';
}

// A step's text and code spans, in order; text outside the spans has its white space collapsed.
function inlineParts(text: string): Inline[] {
  const parts: Inline[] = [];
  let at = 0;
  for (const span of text.matchAll(CODE_SPAN)) {
    if (span.index > at) parts.push(textPart(text.slice(at, span.index)));
    parts.push({ kind: 'code', text: span[2] });
    at = span.index + span[0].length;
  }
  if (at < text.length) parts.push(textPart(text.slice(at)));
  return parts.filter((part) => part.text !== '');
}

function textPart(text: string): Inline {
  return { kind: 'text', text: text.replace(/\s+/g, ' ') };
}
