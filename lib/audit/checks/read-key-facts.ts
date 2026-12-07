import { isAllowed } from '../../parse/robots';
import type {
  CheckDefinition,
  Detail,
  FactState,
  PageFacts,
  Snapshot,
  Status,
} from '../../types';
import {
  HTML_LIMIT,
  PRODUCT_FACT_LABELS,
  type ProductFact,
  countText,
  judgeableOrigins,
  listText,
  productFactStates,
  productPageName,
  readableProductContext,
} from '../facts';

// Policy pages, by their path: Shopify's /policies/…, and shipping or returns pages.
const POLICY_PATH = /\/policies\/|shipping|return|refund/;
const MAX_POLICY_LINKS = 4;

const PRODUCT_FACTS = Object.keys(PRODUCT_FACT_LABELS) as ProductFact[];

const STATE_DETAILS: Readonly<
  Record<FactState, { value: string; status: Status }>
> = {
  found: { value: 'in the visible text', status: 'pass' },
  'jsonld-only': { value: 'only in structured data', status: 'warn' },
  missing: { value: 'not found', status: 'fail' },
  unknown: { value: 'not in the part Botside read', status: 'unknown' },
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
    const origins = judgeableOrigins(s.input.origin, s.records.robots?.result);
    const access = new Map(
      policyLinks.map((link) => [link, policyAccess(s, link, origins)]),
    );
    const linksWith = (wanted: PolicyAccess) =>
      policyLinks.filter((link) => access.get(link) === wanted);
    const blocked = linksWith('blocked');
    const policiesBlocked = blocked.length > 0;
    const factsIn = (state: FactState) =>
      PRODUCT_FACTS.filter((fact) => facts[fact] === state);
    const missing = factsIn('missing');
    const markupOnly = factsIn('jsonld-only');
    // A page cut off at the size limit may hold more past the cut, so what the part read
    // does not show is not known to be absent.
    const cutOff = context.page.result.truncated;
    const unseen = [
      ...factsIn('unknown').map((fact) => `its ${factName(fact)}`),
      ...(cutOff && policyLinks.length === 0
        ? ['a link to a shipping or returns policy']
        : []),
    ];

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
        lead: `${name} links to policy pages that robots.txt blocks for crawlers it does not name (${paths})`,
        rest: `it links to policy pages that robots.txt blocks (${paths})`,
      });
    }
    if (policyLinks.length === 0 && !cutOff) {
      gaps.push({
        lead: `${name} links to no shipping or returns policy, so AI assistants cannot find the store's terms from it`,
        rest: 'it links to no shipping or returns policy',
      });
    }
    const unseenText = listText(unseen, Infinity, 'or');
    const unseenRest =
      unseen.length > 0
        ? [`the part of it Botside read does not show ${unseenText}`]
        : [];

    let status: Status;
    let summary: string;
    if (missing.length > 0) {
      status = 'fail';
      summary = findingsText(
        `${name} has no ${factList(missing, 'or')} that a crawler can read, in its text or its structured data`,
        [...gaps.map((gap) => gap.rest), ...unseenRest],
      );
    } else if (gaps.length > 0) {
      status = 'warn';
      summary = findingsText(gaps[0].lead, [
        ...gaps.slice(1).map((gap) => gap.rest),
        ...unseenRest,
      ]);
    } else if (unseen.length > 0) {
      status = 'unknown';
      summary = `${name} is larger than the ${HTML_LIMIT} of HTML Botside reads, and the part it read does not show ${unseenText}, so ${unseen.length === 1 ? 'it' : 'they'} could not be checked.`;
    } else {
      status = 'pass';
      summary = `${name} shows its ${factList(PRODUCT_FACTS)} as text and links to ${openLinksText(linksWith('open'), linksWith('unchecked'))}.`;
    }
    return {
      status,
      summary,
      details: [
        ...PRODUCT_FACTS.map((fact) => ({
          label: PRODUCT_FACT_LABELS[fact],
          ...STATE_DETAILS[facts[fact]],
        })),
        ...policyDetails(policyLinks, access, cutOff),
      ],
      page: context.where,
      ...(policiesBlocked ? { fixIds: ['robots-unblock-policies'] } : {}),
      data: { facts, policyLinks, policiesBlocked },
    };
  },
};

// The lead finding, then the other gaps: one sentence.
function findingsText(lead: string, rest: readonly string[]): string {
  return `${lead}${rest.length > 0 ? `, and ${listText(rest)}` : ''}.`;
}

function factName(fact: ProductFact): string {
  return PRODUCT_FACT_LABELS[fact].toLowerCase();
}

function factList(
  facts: readonly ProductFact[],
  conjunction: 'and' | 'or' = 'and',
): string {
  return listText(facts.map(factName), Infinity, conjunction);
}

/**
 * The first policy pages the page links to, without fragments: links whose path, in any
 * letter case, holds `/policies/`, `shipping`, `return` or `refund`.
 */
function findPolicyLinks(links: PageFacts['links']): string[] {
  const found: string[] = [];
  for (const { href } of links) {
    const url = URL.parse(href);
    if (url === null || !POLICY_PATH.test(url.pathname.toLowerCase())) continue;
    url.hash = '';
    if (!found.includes(url.href)) found.push(url.href);
    if (found.length === MAX_POLICY_LINKS) break;
  }
  return found;
}

// What robots.txt says about a policy page for the crawlers it does not name (its `*` group):
// open, blocked, or unchecked, on an origin whose robots.txt Botside did not read. An unreachable
// robots.txt disallows everything (RFC 9309).
type PolicyAccess = 'open' | 'blocked' | 'unchecked';

function policyAccess(
  s: Snapshot,
  link: string,
  origins: readonly string[],
): PolicyAccess {
  const url = URL.parse(link);
  if (url === null || !origins.includes(url.origin)) return 'unchecked';
  if (s.robots.state === 'unreachable') return 'blocked';
  return isAllowed(s.robots.file, '*', `${url.pathname}${url.search}`).allowed
    ? 'open'
    : 'blocked';
}

// Where an unchecked policy page is: another origin, which may still be the same site.
const ELSEWHERE = 'on another address, whose robots.txt Botside did not read';

// The policy pages a passing page links to: only those robots.txt could judge count as open.
function openLinksText(
  open: readonly string[],
  unchecked: readonly string[],
): string {
  if (open.length === 0) {
    return `${countText(unchecked.length, 'policy page')} ${ELSEWHERE}`;
  }
  const others =
    unchecked.length === 0 ? '' : `, and ${unchecked.length} more ${ELSEWHERE}`;
  return `${countText(open.length, 'policy page')} that robots.txt does not block${others}`;
}

function policyDetails(
  policyLinks: readonly string[],
  access: ReadonlyMap<string, PolicyAccess>,
  cutOff: boolean,
): Detail[] {
  if (policyLinks.length === 0) {
    return [
      cutOff
        ? {
            label: 'Policy pages',
            value: 'none in the part Botside read',
            status: 'unknown',
          }
        : { label: 'Policy pages', value: 'none linked', status: 'warn' },
    ];
  }
  return policyLinks.map((link): Detail => {
    switch (access.get(link)) {
      case 'blocked':
        return {
          label: 'Policy page',
          value: `${link} (blocked by robots.txt)`,
          status: 'warn',
        };
      case 'open':
        return { label: 'Policy page', value: link, status: 'pass' };
      default:
        return {
          label: 'Policy page',
          value: `${link} (robots.txt for that address not read)`,
          status: 'info',
        };
    }
  });
}

function pathOf(link: string): string {
  return URL.parse(link)?.pathname ?? link;
}
