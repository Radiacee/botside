import type { CheckDefinition, JsonLdBlock, StructuredData } from '../../types';
import { pageReadable } from '../context';
import { listText, unreadablePage } from '../facts';
import { clip } from '../wording';

// A summary names at most this many types and counts the rest.
const MAX_TYPES_NAMED = 8;

// At most this many broken blocks are listed in the details.
const MAX_BROKEN_DETAILS = 10;

// A page whose JSON-LD the check reads, as a summary names it ("on this page") and as a
// detail labels it.
interface ReadPage {
  name: string;
  label: string;
  structured: StructuredData;
}

// The types of `blocks`, each once and bounded for display.
function typesOf(blocks: readonly JsonLdBlock[]): string[] {
  return [...new Set(blocks.flatMap((block) => block.types))].map((type) =>
    clip(type),
  );
}

// Where the blocks were found: "on this page", "on the sampled product page" or both.
function whereFound(pages: readonly ReadPage[]): string {
  return `on ${pages
    .filter((page) => page.structured.blocks.length > 0)
    .map((page) => page.name)
    .join(' and ')}`;
}

// "The structured-data block on …", "Both structured-data blocks on …" or "All 3
// structured-data blocks on …".
function allBlocks(total: number, where: string): string {
  if (total === 1) return `The structured-data block ${where}`;
  return `${total === 2 ? 'Both' : `All ${total}`} structured-data blocks ${where}`;
}

// "1 of the 3 structured-data blocks on … does not parse", or "None of the 3 … parses".
function brokenBlocks(broken: number, total: number, where: string): string {
  if (total === 1) return `The structured-data block ${where} does not parse`;
  if (broken === total) {
    return `None of the ${total} structured-data blocks ${where} parses`;
  }
  const verb = broken === 1 ? 'does' : 'do';
  return `${broken} of the ${total} structured-data blocks ${where} ${verb} not parse`;
}

export const check: CheckDefinition = {
  id: 'google.jsonld-valid',
  group: 'google',
  title: 'Structured data parses',
  evidence: {
    level: 'strong',
    scope: 'Invalid JSON-LD is ignored by every consumer',
    sourceIds: ['google-merchant-listing'],
  },
  weight: 'none',
  fixIds: ['product-jsonld'],
  run: (s) => {
    if (!pageReadable(s.page)) {
      return unreadablePage(s, 'its structured data');
    }
    const pages: ReadPage[] = [
      { name: 'this page', label: 'This page', structured: s.page.structured },
    ];
    const sample = s.productPage;
    if (pageReadable(sample)) {
      pages.push({
        name: 'the sampled product page',
        label: 'Sampled product page',
        structured: sample.structured,
      });
    }
    const blocks = pages.flatMap((page) =>
      page.structured.blocks.map((block) => ({ page, block })),
    );
    const broken = blocks.filter(({ block }) => !block.ok);

    if (broken.length > 0) {
      return {
        status: 'fail',
        summary: `${brokenBlocks(broken.length, blocks.length, whereFound(pages))}, so tools that read structured data, such as Google, ignore ${broken.length === 1 ? 'it' : 'them'}.`,
        details: broken.slice(0, MAX_BROKEN_DETAILS).map(({ page, block }) => ({
          label: `Block ${block.index + 1} on ${page.name}`,
          value: clip(block.error ?? 'Not valid JSON', 160),
          status: 'fail' as const,
        })),
      };
    }

    if (blocks.length > 0) {
      const one = blocks.length === 1;
      const types = typesOf(blocks.map(({ block }) => block));
      const describes =
        types.length > 0
          ? `${one ? 'describes' : 'describe'} ${listText(types, MAX_TYPES_NAMED)}`
          : `${one ? 'declares' : 'declare'} no schema.org type`;
      return {
        status: 'pass',
        summary: `${allBlocks(blocks.length, whereFound(pages))} ${one ? 'parses' : 'parse'} and ${describes}.`,
        details: pages.map(({ label, structured }) => {
          const count = structured.blocks.length;
          const pageTypes = listText(
            typesOf(structured.blocks),
            MAX_TYPES_NAMED,
          );
          return {
            label,
            value:
              count === 0
                ? 'No JSON-LD'
                : `${count} ${count === 1 ? 'block' : 'blocks'}: ${pageTypes || 'no type'}`,
          };
        }),
      };
    }

    const microdata = [
      ...new Set(pages.flatMap((page) => page.structured.microdataTypes)),
    ].map((type) => clip(type));
    const subject =
      pages.length === 1
        ? 'This page has no JSON-LD structured data'
        : 'Neither this page nor the sampled product page has JSON-LD structured data';
    return {
      status: 'info',
      summary:
        microdata.length > 0
          ? `${subject}; Botside found microdata for ${listText(microdata, MAX_TYPES_NAMED)} instead.`
          : `${subject}.`,
    };
  },
};
