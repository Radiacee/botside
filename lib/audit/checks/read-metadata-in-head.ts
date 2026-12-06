import type { FixId } from '../../ids';
import type { CheckDefinition, Detail, PageFacts, Status } from '../../types';
import { pageReadable } from '../context';
import { listText, unreadablePage } from '../facts';

interface RequiredItem {
  item: 'title' | 'description' | 'og:title' | 'og:description' | 'og:image';
  label: string;
  /** How a summary names it; Open Graph items are grouped under one "Open Graph". */
  name: string;
}

// What crawlers and link previews read from the head, in report order.
const REQUIRED: readonly RequiredItem[] = [
  { item: 'title', label: 'Title', name: 'title' },
  { item: 'description', label: 'Meta description', name: 'meta description' },
  { item: 'og:title', label: 'Open Graph title', name: 'title' },
  {
    item: 'og:description',
    label: 'Open Graph description',
    name: 'description',
  },
  { item: 'og:image', label: 'Open Graph image', name: 'image' },
];

const LOOK_THERE = 'where crawlers and link previews look for';

export const check: CheckDefinition = {
  id: 'read.metadata-in-head',
  group: 'read',
  title: 'Metadata is in the head',
  evidence: {
    level: 'strong',
    scope:
      'Crawlers and link previews read the title and description from the head',
    sourceIds: ['next-html-limited-bots'],
  },
  weight: 'medium',
  fixIds: ['meta-open-graph', 'next-metadata-in-head'],
  run: (s) => {
    const { page } = s;
    if (!pageReadable(page)) {
      return unreadablePage(s, 'its title and descriptions');
    }
    const { facts } = page;
    const inBodyOnly = REQUIRED.filter(({ item }) =>
      facts.metaInBody.includes(item),
    );
    const missing = REQUIRED.filter(
      (required) =>
        !inBodyOnly.includes(required) && !isPresent(facts, required),
    );
    const nextjs = s.detection.platform === 'nextjs';
    // Next.js moves streamed metadata into the head with its own setting; the generic fix
    // adds what is absent, and moves the rest on any other platform.
    const fixIds: FixId[] = [
      ...(inBodyOnly.length > 0 && nextjs
        ? (['next-metadata-in-head'] as const)
        : []),
      ...(missing.length > 0 || (inBodyOnly.length > 0 && !nextjs)
        ? (['meta-open-graph'] as const)
        : []),
    ];
    const outcome = {
      details: REQUIRED.map((required) =>
        detail(required, inBodyOnly, missing),
      ),
      data: {
        missing: missing.map(({ item }) => item),
        inBodyOnly: inBodyOnly.map(({ item }) => item),
      },
    };
    if (facts.title === null) {
      return {
        status: 'fail',
        summary:
          'This page has no title, so search results, AI answers and link previews have no name to show for it.',
        fixIds,
        ...outcome,
      };
    }
    if (inBodyOnly.length > 0) {
      const them = inBodyOnly.length === 1 ? 'it' : 'them';
      const why = nextjs
        ? ', as Next.js does for crawlers that are not on its htmlLimitedBots list, which by default leaves out GPTBot and ClaudeBot'
        : '';
      const absent =
        missing.length > 0 ? `, and it has no ${itemsText(missing, 'or')}` : '';
      return {
        status: 'warn',
        summary: `This page's ${itemsText(inBodyOnly)} ${inBodyOnly.length === 1 ? 'is' : 'are'} in the body instead of the head, ${LOOK_THERE} ${them}${why}${absent}.`,
        fixIds,
        ...outcome,
      };
    }
    if (missing.length > 0) {
      return {
        status: 'warn',
        summary: `This page has no ${itemsText(missing, 'or')}, which crawlers and link previews use to describe it.`,
        fixIds,
        ...outcome,
      };
    }
    return {
      status: 'pass',
      summary: `This page has its ${itemsText(REQUIRED)} in the head, ${LOOK_THERE} them.`,
      ...outcome,
    };
  },
};

function isPresent(facts: PageFacts, { item }: RequiredItem): boolean {
  if (item === 'title') return facts.title !== null;
  if (item === 'description') return facts.metaDescription !== null;
  return (facts.og[item] ?? '') !== '';
}

// "title, meta description and Open Graph title and image"
function itemsText(
  items: readonly RequiredItem[],
  conjunction: 'and' | 'or' = 'and',
): string {
  const og = items.filter(({ item }) => item.startsWith('og:'));
  return listText(
    [
      ...items
        .filter(({ item }) => !item.startsWith('og:'))
        .map(({ name }) => name),
      ...(og.length > 0
        ? [
            `Open Graph ${listText(
              og.map(({ name }) => name),
              Infinity,
              conjunction,
            )}`,
          ]
        : []),
    ],
    Infinity,
    conjunction,
  );
}

function detail(
  required: RequiredItem,
  inBodyOnly: readonly RequiredItem[],
  missing: readonly RequiredItem[],
): Detail {
  const { label, item } = required;
  if (missing.includes(required)) {
    const status: Status = item === 'title' ? 'fail' : 'warn';
    return { label, value: 'not found', status };
  }
  return inBodyOnly.includes(required)
    ? { label, value: 'only in the body', status: 'warn' }
    : { label, value: 'in the head', status: 'pass' };
}
