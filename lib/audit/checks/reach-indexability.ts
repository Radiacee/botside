import { parseRobotsDirectives } from '../../parse/html';
import type { CheckDefinition, Detail } from '../../types';
import { pageReadable } from '../context';
import { listText, unreadablePage } from '../facts';

// The most robots rules a summary names; the details list them all.
const MAX_RULES_NAMED = 5;

export const check: CheckDefinition = {
  id: 'reach.indexability',
  group: 'reach',
  title: 'The page can be indexed and quoted',
  evidence: {
    level: 'required',
    scope: 'Google: AI features need an indexed, snippet-eligible page',
    sourceIds: ['google-ai-features'],
  },
  weight: 'critical',
  fixIds: ['noindex-removal'],
  run: (s) => {
    const { page } = s;
    if (!pageReadable(page)) {
      return unreadablePage(s, 'whether it can be indexed');
    }
    const meta = page.facts.robotsDirectives;
    const header = parseRobotsDirectives(page.result.headers['x-robots-tag']);
    const data = {
      metaNoindex: meta.some(isNoindex),
      headerNoindex: header.some(isNoindex),
    };
    const details: Detail[] = [
      { label: 'Robots meta tag', value: rulesText(meta) },
      { label: 'X-Robots-Tag header', value: rulesText(header) },
    ];
    if (data.metaNoindex || data.headerNoindex) {
      const metaRules = meta.filter(isNoindex);
      const headerRules = header.filter(isNoindex);
      return {
        status: 'fail',
        summary: `${saying("This page's", metaRules, headerRules)}, so search engines that follow ${thoseRules(metaRules, headerRules)} will not index this page, which also keeps it out of AI answers drawn from their index.`,
        details,
        fixIds: ['noindex-removal'],
        data,
      };
    }
    const metaLimits = meta.filter(isSnippetBlock);
    const headerLimits = header.filter(isSnippetBlock);
    if (metaLimits.length > 0 || headerLimits.length > 0) {
      return {
        status: 'warn',
        summary: `This page can be indexed, but ${saying('its', metaLimits, headerLimits)}, so search engines that follow ${thoseRules(metaLimits, headerLimits)} will not quote it, which can keep it out of their AI answers too.`,
        details,
        data,
      };
    }
    const rules = [...new Set([...meta, ...header])];
    return {
      status: 'pass',
      summary:
        rules.length === 0
          ? 'This page has no robots meta tag or X-Robots-Tag rule that stops search engines from indexing or quoting it.'
          : `This page's robots rules (${listText(rules, MAX_RULES_NAMED)}) let search engines index and quote it.`,
      details,
      data,
    };
  },
};

// `none` means `noindex, nofollow`.
function isNoindex(rule: string): boolean {
  return rule === 'noindex' || rule === 'none';
}

// `max-snippet:-1` means no limit; only a limit of zero rules out snippets.
function isSnippetBlock(rule: string): boolean {
  if (rule === 'nosnippet') return true;
  const limit = /^max-snippet:(-?\d+)$/.exec(rule);
  return limit !== null && Number(limit[1]) === 0;
}

// What the meta tag and the header say, each where it says it: `owner` starts the first
// clause ("This page's robots meta tag says "noindex"") and "its" starts the second.
function saying(
  owner: string,
  metaRules: readonly string[],
  headerRules: readonly string[],
): string {
  const clauses = [
    ...(metaRules.length > 0
      ? [`robots meta tag says ${quoted(metaRules)}`]
      : []),
    ...(headerRules.length > 0
      ? [`X-Robots-Tag header says ${quoted(headerRules)}`]
      : []),
  ];
  return clauses
    .map((clause, i) => `${i === 0 ? owner : 'its'} ${clause}`)
    .join(' and ');
}

// The facts do not keep which crawler a rule names (every crawler, Googlebot or Bingbot), so
// a summary speaks of the search engines that follow it rather than naming any.
function thoseRules(
  metaRules: readonly string[],
  headerRules: readonly string[],
): string {
  return metaRules.length + headerRules.length === 1
    ? 'that rule'
    : 'those rules';
}

function quoted(rules: readonly string[]): string {
  return listText(
    rules.map((rule) =>
      rule === 'none' ? '"none" (noindex, nofollow)' : `"${rule}"`,
    ),
  );
}

function rulesText(rules: readonly string[]): string {
  return rules.length === 0 ? 'not set' : rules.join(', ');
}
