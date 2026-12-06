import type { Snippet } from '../types';

/**
 * An instructions snippet: `steps` as a numbered Markdown list, then each of `blocks` (fenced
 * code, as `fence` writes it) after a blank line. No file name and no caveats.
 */
export function instructions(
  steps: readonly string[],
  blocks: readonly string[] = [],
): Snippet {
  const list = steps.map((step, index) => `${index + 1}. ${step}\n`).join('');
  return {
    kind: 'instructions',
    lang: 'md',
    code: list + blocks.map((block) => `\n${block}\n`).join(''),
    caveats: [],
  };
}
