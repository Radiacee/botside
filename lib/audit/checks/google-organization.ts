import { ORGANIZATION_TYPES } from '../../data/organization-types';
import type { CheckDefinition, Detail, StructuredData } from '../../types';
import { pageReadable } from '../context';
import { clip, listPhrase } from '../wording';

// What a business node says about the business.
interface Business {
  type: string; // the node's first Organization type, such as Restaurant
  name: string | null;
  url: string | null;
  gaps: string[]; // what it lacks, as a summary names it
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The first non-blank string among a property's values. A value object (`{"@value": …}`)
// gives its value; with `references`, a node reference (`{"@id": …}`) gives its IRI.
function firstText(value: unknown, references = false): string | null {
  for (const entry of Array.isArray(value) ? value : [value]) {
    const text = isRecord(entry)
      ? (entry['@value'] ?? (references ? entry['@id'] : undefined))
      : entry;
    if (typeof text === 'string' && text.trim() !== '') return text.trim();
  }
  return null;
}

function readBusiness(type: string, data: Record<string, unknown>): Business {
  const name = firstText(data.name);
  const url = firstText(data.url, true);
  const gaps: string[] = [];
  if (name === null) gaps.push('name');
  if (url === null) gaps.push('web address (url)');
  return { type, name, url, gaps };
}

// The business node, of Organization or any type below it, with the fewest gaps; the first
// in page order on a tie. Null when the page has none. Node types are short names already,
// as the set holds them.
function bestBusiness(structured: StructuredData): Business | null {
  let best: Business | null = null;
  for (const node of structured.nodes) {
    const type = node.types.find((t) => ORGANIZATION_TYPES.has(t));
    if (type === undefined) continue;
    const business = readBusiness(type, node.data);
    if (best === null || business.gaps.length < best.gaps.length) {
      best = business;
    }
  }
  return best;
}

function businessDetails(business: Business): Detail[] {
  const found = (label: string, text: string | null): Detail =>
    text === null
      ? { label, value: 'Not found', status: 'warn' }
      : { label, value: clip(text), status: 'pass' };
  return [
    { label: 'Type', value: business.type },
    found('Name', business.name),
    found('Web address', business.url),
  ];
}

export const check: CheckDefinition = {
  id: 'google.organization',
  group: 'google',
  title: 'Organization details',
  evidence: {
    level: 'emerging',
    scope: 'Entity data for the business; no measured effect on AI citations',
    sourceIds: ['ahrefs-schema-study'],
  },
  weight: 'none',
  fixIds: ['organization-jsonld'],
  run: (s) => {
    if (!pageReadable(s.page) || s.page.structured === null) {
      return {
        status: 'unknown',
        summary:
          'The page could not be read, so its business details could not be checked.',
      };
    }
    if (s.pageType !== 'home') {
      return {
        status: 'na',
        summary:
          'Business details are checked on the home page, and this is not the home page.',
      };
    }
    const best = bestBusiness(s.page.structured);
    // JSON-LD wins: microdata, which Botside does not read, counts only without a
    // JSON-LD business node, as for products.
    if (best === null) {
      const { microdataTypes } = s.page.structured;
      if (microdataTypes.some((type) => ORGANIZATION_TYPES.has(type))) {
        return {
          status: 'unknown',
          summary:
            'This home page describes the business in microdata, which Botside does not read, so its business details could not be checked.',
        };
      }
      return {
        status: 'warn',
        summary:
          "Botside found no Organization or LocalBusiness data on this home page that gives the business's name and web address.",
        fixIds: ['organization-jsonld'],
      };
    }
    if (best.name !== null && best.url !== null) {
      return {
        status: 'pass',
        summary: `This home page's structured data names the business, ${clip(best.name)}, and gives its web address.`,
        details: businessDetails(best),
      };
    }
    return {
      status: 'warn',
      summary: `This home page's ${best.type} data lacks the business's ${listPhrase(best.gaps)}.`,
      details: businessDetails(best),
      fixIds: ['organization-jsonld'],
    };
  },
};
