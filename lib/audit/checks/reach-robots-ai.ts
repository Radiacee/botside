import { AI_BOTS, type AiBot } from '../../data/ai-bots';
import { isAllowed } from '../../parse/robots';
import type {
  CheckDefinition,
  CheckOutcome,
  Detail,
  FetchErrorCode,
  Snapshot,
  Status,
} from '../../types';
import {
  judgeableOrigins,
  listText,
  robotsChallenge,
  robotsProblem,
  unreachableSite,
} from '../facts';

const NON_CORE_SEARCH = AI_BOTS.filter(
  (bot) => bot.class === 'search' && !bot.core,
);

// robots.txt fetch failures of Botside's own making: they say nothing about the site.
const OWN_LIMITS: ReadonlySet<FetchErrorCode> = new Set<FetchErrorCode>([
  'budget-exceeded',
  'self-scan',
  'blocked-url',
]);

export const check: CheckDefinition = {
  id: 'reach.robots-ai',
  group: 'reach',
  title: 'robots.txt lets AI search bots in',
  evidence: {
    level: 'required',
    scope: 'Robots Exclusion Protocol (RFC 9309), for crawlers that honour it',
    sourceIds: [
      'rfc9309',
      'openai-bots',
      'anthropic-bots',
      'perplexity-bots',
      'google-crawlers',
      'bing-ai-controls',
    ],
  },
  weight: 'critical',
  fixIds: ['robots-ai-rules'],
  run: (s) => {
    // RFC 9309 §2.3.1.4: when robots.txt is unreachable, crawlers assume that everything is
    // disallowed. Decided before any rule is read: without a file, isAllowed allows all.
    const unreachable = s.robots.state === 'unreachable';
    // A site that cannot be reached at all says nothing about its robots.txt rules.
    const site = unreachableSite(s);
    if (site !== null) {
      return {
        status: 'unknown',
        summary: `The site could not be reached (${site.reason}), so Botside cannot tell which AI crawlers its robots.txt lets in.`,
      };
    }
    // A bot challenge in place of robots.txt kept Botside from the rules: it says nothing
    // about them, and an unverified client is no guide to what verified crawlers get.
    const challenge = robotsChallenge(s);
    const robotsResult = s.records.robots?.result;
    if (challenge !== null && robotsResult?.ok) {
      return {
        status: 'unknown',
        summary: `${challenge.vendor} answered Botside's request for this site's robots.txt with a bot challenge, so Botside could not read the file and cannot tell which AI crawlers it lets in.`,
        details: [
          ...(challenge.signal === null
            ? []
            : [{ label: 'Challenge signal', value: challenge.signal }]),
          { label: 'HTTP status', value: String(robotsResult.status) },
        ],
      };
    }
    if (unreachable && keptOutByOwnLimits(s)) {
      return {
        status: 'unknown',
        summary: `This site's robots.txt ${robotsProblem(s)}, so Botside cannot tell which AI crawlers it lets in.`,
      };
    }
    // Every bot is blocked everywhere when robots.txt is unreachable, so only the audited
    // path is listed then.
    const where = unreachable
      ? { paths: [s.input.pathAndQuery], uncheckedOrigin: null }
      : pagePaths(s);
    if (where === null) {
      return {
        status: 'unknown',
        summary:
          "Botside cannot tell which AI crawlers may read this page: this site's robots.txt kept it from reaching the page and from seeing which page the site sends crawlers to.",
      };
    }
    const { paths, uncheckedOrigin } = where;
    // The paths that keep each bot out: to read the page it must be allowed at every one.
    const blockedAt = new Map(
      AI_BOTS.map((bot) => [
        bot,
        unreachable
          ? paths
          : paths.filter(
              (path) => !isAllowed(s.robots.file, bot.token, path).allowed,
            ),
      ]),
    );
    const blocked = AI_BOTS.filter(
      (bot) => (blockedAt.get(bot) ?? []).length > 0,
    );
    const isBlocked = (bot: AiBot) => blocked.includes(bot);
    const tokens = (keep: (bot: AiBot) => boolean) =>
      blocked.filter(keep).map((bot) => bot.token);
    const details: Detail[] = [
      ...AI_BOTS.map((bot) => ({
        label: bot.token,
        value: `${verdict(blockedAt.get(bot) ?? [], paths)} (${bot.operator})`,
        status: rowStatus(bot, isBlocked(bot)),
      })),
      ...(uncheckedOrigin === null
        ? []
        : [
            {
              label: 'Final host',
              value: `${uncheckedOrigin} not checked: the page redirects there, and its robots.txt was not fetched`,
              status: 'info' as const,
            },
          ]),
    ];
    const outcome = (
      status: Status,
      summary: string,
      fix = true,
    ): CheckOutcome => ({
      status,
      summary,
      details,
      ...(fix ? { fixIds: ['robots-ai-rules'] } : {}),
      data: {
        blockedSearch: tokens((bot) => bot.class === 'search'),
        blockedUser: tokens((bot) => bot.class === 'user'),
        blockedTraining: tokens(isTrainingOrControl),
      },
    });

    if (unreachable) return outcome('fail', unreachableSummary(s), false);
    const core = blocked.filter((bot) => bot.core);
    if (core.length > 0) {
      return outcome(
        'fail',
        `This site's robots.txt blocks ${listText(
          core.map((bot) => bot.token),
        )} from this page, so ${operators(core)} cannot read it for search results or the AI answers built on them.`,
      );
    }
    const search = blocked.filter((bot) => bot.class === 'search');
    if (search.length === NON_CORE_SEARCH.length) {
      const examples = listText(search.slice(0, 2).map((bot) => bot.token));
      return outcome(
        'fail',
        `This site's robots.txt blocks all ${search.length} AI search crawlers Botside checks, including ${examples}, so AI search tools cannot read this page.`,
      );
    }
    if (search.length > 0) {
      return outcome(
        'warn',
        `This site's robots.txt blocks ${listText(
          search.map((bot) => bot.token),
          3,
        )} from this page, so ${operators(search)} cannot use it in AI search answers.`,
      );
    }
    const users = blocked.filter(
      (bot) => bot.class === 'user' && bot.honoursRobots === 'yes',
    );
    if (users.length > 0) {
      const assistants =
        users.length === 1
          ? `${users[0].operator}'s assistant`
          : `the assistants of ${operators(users)}`;
      return outcome(
        'warn',
        `This site's robots.txt blocks ${listText(
          users.map((bot) => bot.token),
        )}, so ${assistants} cannot open this page when someone asks for it.`,
      );
    }
    return outcome(
      'pass',
      passSummary(s, blocked.filter(isTrainingOrControl)),
      false,
    );
  },
};

/**
 * The paths a crawler must be allowed to fetch to read the page: the audited path and the
 * URL the page ended at, when robots.txt can judge its origin (see `judgeableOrigins`). The
 * page ends at its final URL, or, when robots.txt disallowed it, at the URL robots.txt
 * disallowed (the page itself, or a redirect hop). A URL on any other origin is not
 * checked: `uncheckedOrigin` names it. Null when robots.txt disallowed the page without
 * naming the URL, so where the page leads cannot be told.
 */
function pagePaths(
  s: Snapshot,
): { paths: string[]; uncheckedOrigin: string | null } | null {
  const input = s.input.pathAndQuery;
  const { result } = s.page;
  let end: string | undefined;
  if (result.ok) {
    end = result.finalUrl;
  } else if (result.code === 'robots-disallowed') {
    if (result.url === undefined) return null;
    end = result.url;
  }
  const final = end === undefined ? null : URL.parse(end);
  if (final === null) return { paths: [input], uncheckedOrigin: null };
  const judgeable = judgeableOrigins(s.input.origin, s.records.robots?.result);
  if (!judgeable.includes(final.origin)) {
    return { paths: [input], uncheckedOrigin: final.origin };
  }
  const path = `${final.pathname}${final.search}`;
  return {
    paths: path === input ? [input] : [input, path],
    uncheckedOrigin: null,
  };
}

function keptOutByOwnLimits(s: Snapshot): boolean {
  const result = s.records.robots?.result;
  return result !== undefined && !result.ok && OWN_LIMITS.has(result.code);
}

// "allowed", "blocked", or "blocked at /en-us/" when only one of the checked paths blocks.
function verdict(
  blockedAt: readonly string[],
  paths: readonly string[],
): string {
  if (blockedAt.length === 0) return 'allowed';
  return blockedAt.length < paths.length
    ? `blocked at ${blockedAt[0]}`
    : 'blocked';
}

function isTrainingOrControl(bot: AiBot): boolean {
  return bot.class === 'training' || bot.class === 'control';
}

// A row's status: what blocking that bot means for the check. Training bots and control
// tokens are the site's call either way.
function rowStatus(bot: AiBot, blocked: boolean): Status {
  if (isTrainingOrControl(bot)) return 'info';
  if (!blocked) return 'pass';
  if (bot.core) return 'fail';
  if (bot.class === 'search' || bot.honoursRobots === 'yes') return 'warn';
  return 'info';
}

function operators(bots: readonly AiBot[]): string {
  return listText([...new Set(bots.map((bot) => bot.operator))]);
}

function unreachableSummary(s: Snapshot): string {
  return `This site's robots.txt ${robotsProblem(s)}, so crawlers that follow the robots standard must treat the whole site as off-limits.`;
}

function passSummary(s: Snapshot, training: readonly AiBot[]): string {
  if (s.robots.state === 'absent') {
    return 'This site has no robots.txt, so every crawler may read this page.';
  }
  const allowed =
    "This site's robots.txt lets Googlebot, bingbot and every AI search crawler Botside checks read this page";
  if (training.length === 0) return `${allowed}.`;
  const names = listText(
    training.map((bot) => bot.token),
    3,
  );
  return `${allowed}; it opts out of AI training by ${names}, which is your call.`;
}
