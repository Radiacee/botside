import { isAllowed } from '../../parse/robots';
import type {
  CheckDefinition,
  Detail,
  PageFacts,
  Snapshot,
  Status,
} from '../../types';
import {
  PRODUCT_FACT_LABELS,
  type ProductFact,
  type ProductFactState,
  countText,
  listText,
  parseUrl,
  productFactStates,
  productPageName,
  readableProductContext,
} from '../facts';

// Policy pages, by their path: Shopify's /policies/…, and shipping or returns pages.
const POLICY_PATH = /\/policies\/|shipping|return|refund/;
const MAX_POLICY_LINKS = 4;

const PRODUCT_FACTS = Object.keys(PRODUCT_FACT_LABELS) as ProductFact[];

const STATE_DETAILS: Readonly<
  Record<ProductFactState, { value: string; status: Status }>
> = {
  found: { value: 'in the visible text', status: 'pass' },
  'jsonld-only': { value: 'only in structured data', status: 'warn' },
  missing: { value: 'not found', status: 'fail' },
};

export const check: CheckDefinition = {
  id: 'read.key-facts',
  group: 'read',
  title: 'Product facts are readable',
  evidence: {
    level: 'strong',
    scope:
      'Facts must be in the HTML a crawler receives; visible text beats markup-only',
    sourceIds: ['vercel-ai-crawler', 'searchviu-jsonld-test', 'shopify-robots'],
  },
  weight: 'high',
  fixIds: ['robots-unblock-policies'],
  run: (s) => {
    const context = readableProductContext(s, 'product facts');
    if (!context.ok) return context.outcome;
    const facts = productFactStates(context.page);
    const policyLinks = findPolicyLinks(context.page.facts.links);
    const blocked = policyLinks.filter((link) => blockedByRobots(s, link));
    const policiesBlocked = blocked.length > 0;
    const missing = PRODUCT_FACTS.filter((fact) => facts[fact] === 'missing');
    const markupOnly = PRODUCT_FACTS.filter(
      (fact) => facts[fact] === 'jsonld-only',
    );

    // The gaps that warn, each worded to lead the summary or to follow its lead.
    const name = productPageName(context);
    const gaps: { lead: string; rest: string }[] = [];
    if (markupOnly.length > 0) {
      const list = factList(markupOnly);
      gaps.push({
        lead: `${name} shows its ${list} only in structured data, which AI assistants may skip`,
        rest: `its ${list} ${markupOnly.length === 1 ? 'is' : 'are'} only in structured data`,
      });
    }
    if (policiesBlocked) {
      const paths = listText(blocked.map(pathOf));
      gaps.push({
        lead: `${name} links to policy pages that robots.txt blocks for every crawler (${paths})`,
        rest: `it links to policy pages that robots.txt blocks (${paths})`,
      });
    }
    if (policyLinks.length === 0) {
      gaps.push({
        lead: `${name} links to no shipping or returns policy, so AI assistants cannot find the store's terms from it`,
        rest: 'it links to no shipping or returns policy',
      });
    }

    let status: Status;
    let summary: string;
    if (missing.length > 0) {
      status = 'fail';
      summary = findingsText(
        `${name} has no ${factList(missing, 'or')} that a crawler can read, in its text or its structured data`,
        gaps,
      );
    } else if (gaps.length > 0) {
      status = 'warn';
      summary = findingsText(gaps[0].lead, gaps.slice(1));
    } else {
      status = 'pass';
      summary = `${name} shows its ${factList(PRODUCT_FACTS)} as text and links to ${countText(policyLinks.length, 'policy page')} that robots.txt does not block.`;
    }
    return {
      status,
      summary,
      details: [
        ...PRODUCT_FACTS.map((fact) => ({
          label: PRODUCT_FACT_LABELS[fact],
          ...STATE_DETAILS[facts[fact]],
        })),
        ...policyDetails(policyLinks, blocked),
      ],
      page: context.where,
      ...(policiesBlocked ? { fixIds: ['robots-unblock-policies'] } : {}),
      data: { facts, policyLinks, policiesBlocked },
    };
  },
};

// The lead finding, then the other gaps: one sentence.
function findingsText(
  lead: string,
  others: readonly { rest: string }[],
): string {
  const rest = others.map((gap) => gap.rest);
  return `${lead}${rest.length > 0 ? `, and ${listText(rest)}` : ''}.`;
}

function factList(
  facts: readonly ProductFact[],
  conjunction: 'and' | 'or' = 'and',
): string {
  return listText(
    facts.map((fact) => PRODUCT_FACT_LABELS[fact].toLowerCase()),
    Infinity,
    conjunction,
  );
}

/**
 * The first policy pages the page links to, without fragments: links whose path, in any
 * letter case, holds `/policies/`, `shipping`, `return` or `refund`.
 */
function findPolicyLinks(links: PageFacts['links']): string[] {
  const found: string[] = [];
  for (const { href } of links) {
    const url = parseUrl(href);
    if (url === null || !POLICY_PATH.test(url.pathname.toLowerCase())) continue;
    url.hash = '';
    if (!found.includes(url.href)) found.push(url.href);
    if (found.length === MAX_POLICY_LINKS) break;
  }
  return found;
}

/**
 * Whether robots.txt keeps every crawler (its `*` group) from `link`. It speaks only for its
 * own site: the audited origin, and the origin it was served from after any redirect. An
 * unreachable robots.txt disallows everything (RFC 9309).
 */
function blockedByRobots(s: Snapshot, link: string): boolean {
  const url = parseUrl(link);
  if (url === null || !robotsOrigins(s).includes(url.origin)) return false;
  if (s.robots.state === 'unreachable') return true;
  return !isAllowed(s.robots.file, '*', `${url.pathname}${url.search}`).allowed;
}

function robotsOrigins(s: Snapshot): string[] {
  const result = s.records.robots?.result;
  const servedFrom = result?.ok ? parseUrl(result.finalUrl)?.origin : null;
  return servedFrom ? [s.input.origin, servedFrom] : [s.input.origin];
}

function policyDetails(
  policyLinks: readonly string[],
  blocked: readonly string[],
): Detail[] {
  if (policyLinks.length === 0) {
    return [{ label: 'Policy pages', value: 'none linked', status: 'warn' }];
  }
  return policyLinks.map((link) =>
    blocked.includes(link)
      ? {
          label: 'Policy page',
          value: `${link} (blocked by robots.txt)`,
          status: 'warn',
        }
      : { label: 'Policy page', value: link, status: 'pass' },
  );
}

function pathOf(link: string): string {
  return parseUrl(link)?.pathname ?? link;
}
