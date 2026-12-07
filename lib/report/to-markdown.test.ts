import { afterEach, describe, expect, it, vi } from 'vitest';
import { scoreChecks } from '@/lib/audit/score';
import { AUTHOR, EXPORT, THRESHOLDS } from '@/lib/config';
import { SOURCES } from '@/lib/data/sources';
import { mdText } from '@/lib/fixes/escape';
import { fixMeta } from '@/lib/fixes/meta';
import { fixesForReport, getFix } from '@/lib/fixes/registry';
import type { CheckId, FixId, Platform } from '@/lib/ids';
import { siteUrl } from '@/lib/site';
import type { AuditReport, CheckResult, Fix, Snippet } from '@/lib/types';
import {
  HOSTILE,
  HOSTILE_MARKERS,
  hostileContext,
} from '@/test/helpers/fix-context';
import { makeReport } from '@/test/helpers/report';
import { reportSections } from './sections';
import { toMarkdown } from './to-markdown';

const SITE = 'https://botside.example';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Makes the registry's generator for `id` return `fix` (its metadata plus `snippets`). */
function injectFix(
  id: FixId,
  snippets: Partial<Record<Platform, Snippet>> = {},
): Fix {
  const fix: Fix = { ...fixMeta(id), snippets };
  vi.spyOn(getFix(id), 'generate').mockReturnValue(fix);
  return fix;
}

function checkOf(report: AuditReport, id: CheckId): CheckResult {
  const found = report.checks.find((check) => check.id === id);
  if (found === undefined) throw new Error(`The report has no ${id} check`);
  return found;
}

/** The document's lines outside fenced code blocks, and the number of fenced blocks. */
function outsideFences(markdown: string): { lines: string[]; fences: number } {
  const lines: string[] = [];
  let fences = 0;
  let open: string | null = null;
  for (const line of markdown.split('\n')) {
    if (open === null) {
      const start = /^(`{3,})[a-z]*$/.exec(line);
      if (start !== null) {
        open = start[1];
        fences += 1;
      } else {
        lines.push(line);
      }
    } else if (line === open) {
      open = null;
    }
  }
  expect(open).toBeNull();
  return { lines, fences };
}

function headingLines(markdown: string): string[] {
  return outsideFences(markdown).lines.filter((line) => /^#{1,3} /.test(line));
}

/** The headings the exporter writes for `report`. */
function expectedHeadingCount(report: AuditReport): number {
  const sections = reportSections(report);
  const blocks = (checks: readonly CheckResult[]) =>
    checks.length > 0 ? 1 + checks.length : 0;
  const list = (checks: readonly CheckResult[]) => (checks.length > 0 ? 1 : 0);
  return (
    2 + // title and score
    blocks(sections.fixList) +
    blocks(sections.google) +
    list(sections.handled) +
    blocks(sections.optional) +
    list(sections.passed) +
    list(sections.notAssessed) +
    1 // what the bot received
  );
}

/** One failed and one warned Reach or Read check, a failed Google check, a handled one. */
function mixedReport(): AuditReport {
  return makeReport({
    checks: {
      'reach.robots-ai': {
        status: 'fail',
        summary: 'robots.txt blocks AI search crawlers.',
        details: [{ label: 'GPTBot', value: 'blocked' }],
        fixIds: ['robots-ai-rules'],
      },
      'read.metadata-in-head': {
        status: 'warn',
        summary: 'Some metadata is in the body.',
        fixIds: ['meta-open-graph', 'robots-ai-rules'],
      },
      'google.product-listing': {
        status: 'fail',
        summary: 'The product lacks a price.',
      },
      'agents.ucp-profile': { status: 'pass', handledByPlatform: true },
      'read.semantic-html': {
        status: 'unknown',
        summary: 'The page could not be read.',
      },
    },
  });
}

describe('toMarkdown', () => {
  it('writes the sections in order and only the headings it means to', () => {
    injectFix('robots-ai-rules');
    injectFix('meta-open-graph');
    const report = mixedReport();
    const markdown = toMarkdown(report, { siteUrl: SITE });

    const headings = headingLines(markdown);
    expect(headings).toHaveLength(expectedHeadingCount(report));
    const top = headings.filter((line) => /^#{1,2} /.test(line));
    expect(top).toEqual([
      '# AI-readiness report: healthy.example',
      '## Score',
      '## Fix list',
      '## Google merchant-listing eligibility',
      '## Handled for you',
      '## Optional and unproven',
      '## Passed',
      '## Could not be assessed',
      '## What the bot received',
    ]);
    const numbered = headings.filter((line) => /^### \d+\. /.test(line));
    expect(numbered).toEqual(
      reportSections(report).fixList.map(
        (check, index) => `### ${index + 1}. ${mdText(check.title)}`,
      ),
    );
    expect(markdown).toContain(
      '**FAIL** · REQUIRED: Robots Exclusion Protocol \\(RFC 9309\\), for crawlers that honour it',
    );
    expect(markdown).toContain('**WARNING** · STRONG: ');
    expect(markdown).toContain('- GPTBot: blocked');
    expect(markdown).toContain(
      `- ${mdText(checkOf(report, 'agents.ucp-profile').title)}: `,
    );
    expect(markdown).toContain(
      `- ${mdText(checkOf(report, 'read.semantic-html').title)}: The page could not be read.`,
    );
  });

  it('writes the header from the report', () => {
    const report = structuredClone(makeReport());
    report.region = 'Frankfurt';
    report.fetchedAt = '2026-12-06T10:00:59.000Z';
    checkOf(report, 'reach.content-signals').summary =
      'Moved to https://a.example and WWW.b.example.';

    const markdown = toMarkdown(report, { siteUrl: SITE });

    expect(markdown).toContain('- **Page:** https\\://healthy.example/\n');
    expect(markdown).toContain(
      'Moved to https\\://a.example and WWW\\.b.example.',
    );
    expect(markdown).toContain('- **Platform:** HTML (low confidence)\n');
    expect(markdown).toContain(
      '- **Scanned:** 2026-12-06 10:00 UTC, from Frankfurt. Prices and availability can differ by market.\n',
    );
    expect(markdown).toContain(
      `- **Checks assessed:** ${report.score.assessed} of ${report.score.total}\n`,
    );
  });

  it('prints a fix offered by two checks once, and points to it from the second', () => {
    const shared = injectFix('robots-ai-rules');
    injectFix('meta-open-graph');
    const markdown = toMarkdown(mixedReport(), { siteUrl: SITE });

    const full = `**Fix: ${shared.title}**`;
    expect(markdown.split(full)).toHaveLength(2);
    expect(markdown).toContain(`Fix: see "${shared.title}" above.`);
    expect(markdown.indexOf(full)).toBeLessThan(
      markdown.indexOf(`Fix: see "${shared.title}" above.`),
    );
  });

  it('prints code, instructions and the platform the reader chose', () => {
    const report = makeReport({
      checks: {
        'reach.robots-ai': { status: 'fail', fixIds: ['robots-ai-rules'] },
        'reach.sitemap': { status: 'warn', fixIds: ['sitemap'] },
        'read.metadata-in-head': {
          status: 'warn',
          fixIds: ['meta-open-graph'],
        },
      },
    });
    injectFix('robots-ai-rules', {
      html: {
        kind: 'code',
        lang: 'txt',
        filename: 'robots.txt',
        code: 'User-agent: *\nAllow: /\n',
        caveats: ['Keep your own <head> rules.'],
      },
      webflow: {
        kind: 'instructions',
        lang: 'md',
        code: '1. Open **Site settings**.\n2. Edit the robots.txt field.\n',
        caveats: [],
      },
    });
    injectFix('sitemap', {
      html: {
        kind: 'code',
        lang: 'html',
        code: '<pre>```js\nx\n```</pre>\n',
        caveats: [],
      },
    });
    const missing = injectFix('meta-open-graph', {
      webflow: {
        kind: 'instructions',
        lang: 'md',
        code: '1. Open the page settings.\n',
        caveats: [],
      },
    });

    const html = toMarkdown(report, { siteUrl: SITE });
    expect(html).toContain(
      'robots.txt\n\n```txt\nUser-agent: *\nAllow: /\n```',
    );
    expect(html).toContain('- Keep your own &lt;head&gt; rules.');
    expect(html).toContain('````html\n<pre>```js\nx\n```</pre>\n````');
    expect(html).toContain(
      `**Fix: ${missing.title}** (minutes, developer)\n\n${mdText(missing.why)}\n\nThere is no HTML version of this fix.`,
    );
    expect(html).not.toContain('fixes shown for');

    const webflow = toMarkdown(report, { siteUrl: SITE, platform: 'webflow' });
    expect(webflow).toContain(
      '1. Open **Site settings**.\n2. Edit the robots.txt field.\n',
    );
    expect(webflow).not.toContain('```txt\nUser-agent: *\nAllow: /\n```');
    expect(webflow).toContain(
      '- **Platform:** HTML (low confidence); fixes shown for Webflow\n',
    );
    expect(webflow).toContain('There is no Webflow version of this fix.');
  });

  it('cites the sources of each check', () => {
    injectFix('robots-ai-rules');
    injectFix('meta-open-graph');
    const report = mixedReport();
    const markdown = toMarkdown(report, { siteUrl: SITE });

    const check = checkOf(report, 'reach.robots-ai');
    const links = check.evidence.sourceIds.map(
      (id) => `[${SOURCES[id].title}](${SOURCES[id].url})`,
    );
    expect(links.length).toBeGreaterThan(0);
    expect(markdown).toContain(`Sources: ${links.join(', ')}`);
  });

  it('writes the score, a capped score and a score that could not be given', () => {
    const plain = makeReport();
    const { score, groups } = plain.score;
    expect(toMarkdown(plain, { siteUrl: SITE })).toContain(
      `## Score\n\n**${score} / 100** for reach and readability (reach ${groups.reach}, read ${groups.read}).\n`,
    );

    const capped = makeReport({
      checks: { 'reach.fetch': { status: 'fail' } },
    });
    capped.score = scoreChecks(capped.checks);
    expect(capped.score.capped).toBe(true);
    expect(toMarkdown(capped, { siteUrl: SITE })).toContain(
      `**${capped.score.score} / 100** for reach and readability (reach ${capped.score.groups.reach}, read ${capped.score.groups.read}). A failed critical check caps the score at ${THRESHOLDS.criticalCap}.\n`,
    );

    const unread = makeReport({
      checks: { 'read.raw-text': { status: 'unknown' } },
    });
    unread.score = scoreChecks(unread.checks);
    expect(unread.score.assessable).toBe(false);
    const markdown = toMarkdown(unread, { siteUrl: SITE });
    expect(markdown).toContain(`## Score\n\n**Not assessable.** `);
    expect(markdown).not.toMatch(/\/ 100/);
  });

  it('writes the bot view and the footer', () => {
    const report = structuredClone(makeReport());
    report.botView.facts = [
      { label: 'Product name', state: 'found' },
      { label: 'Price', state: 'jsonld-only' },
      { label: 'Stock', state: 'missing' },
    ];
    report.botView.excerpt = 'word '.repeat(EXPORT.botViewChars);

    const markdown = toMarkdown(report, { siteUrl: SITE });

    expect(markdown).toContain(
      `## What the bot received\n\n${report.botView.wordCount} words in ${report.botView.htmlBytes} bytes of HTML.\n\nProduct name: found; Price: only in structured data; Stock: missing\n\n> word word`,
    );
    const quote = markdown
      .split('\n')
      .findLast((line) => line.startsWith('> '));
    expect(quote?.endsWith('…')).toBe(true);
    expect(quote?.length).toBeLessThanOrEqual(EXPORT.botViewChars + 3);
    expect(
      markdown.endsWith(
        `\n\n---\n\nReport by [Botside](${SITE}): fixes, not scores; evidence, not hype.\n\nNeed a hand with these fixes? <${AUTHOR.hireUrl}>\n`,
      ),
    ).toBe(true);
  });

  it('keeps hostile text inert', () => {
    const base = makeReport({
      fixContext: hostileContext(),
      checks: {
        'reach.fetch': {
          status: 'fail',
          summary: HOSTILE,
          details: [{ label: HOSTILE, value: HOSTILE }],
        },
        'read.raw-text': {
          status: 'warn',
          summary:
            '![x](https://t.example/p.png) [y](javascript:alert(1)) `z`' +
            '\n# not a heading',
        },
      },
    });
    const report = structuredClone(base);
    report.botView.excerpt = HOSTILE;
    report.host = HOSTILE;
    report.url = HOSTILE;
    report.region = HOSTILE;
    checkOf(report, 'reach.sitemap').title = HOSTILE;

    const markdown = toMarkdown(report, { siteUrl: SITE });

    for (const marker of HOSTILE_MARKERS) {
      expect(markdown).not.toContain(marker);
    }
    expect(markdown).not.toContain('could not be generated');
    // Instructions are Botside's own Markdown, printed verbatim (code spans, fences and
    // all); every check below is about the text around them.
    const platform = report.detection.platform;
    const snippets = fixesForReport(report).flatMap(({ fix }) => {
      const snippet = fix.snippets[platform];
      return snippet === undefined ? [] : [snippet];
    });
    let written = markdown;
    for (const snippet of snippets) {
      if (snippet.kind !== 'instructions') continue;
      const text = snippet.code.replace(/\n+$/, '');
      expect(written).toContain(text);
      written = written.replace(text, 'INSTRUCTIONS');
    }
    const { lines, fences } = outsideFences(written);
    const outside = lines.join('\n');
    expect(outside).not.toContain('![');
    const targets = [
      ...Object.values(SOURCES).map((source) => source.url),
      SITE,
    ];
    for (const match of outside.matchAll(/\]\(/g)) {
      const rest = outside.slice(match.index + 2);
      expect(targets.some((url) => rest.startsWith(`${url})`))).toBe(true);
    }
    expect(outside.match(/(?<!\\)`/g)).toBeNull();
    expect(lines.filter((line) => line.startsWith('#'))).toHaveLength(
      expectedHeadingCount(report),
    );
    expect(snippets.some((snippet) => snippet.kind === 'instructions')).toBe(
      true,
    );
    expect(fences).toBe(
      snippets.filter((snippet) => snippet.kind === 'code').length,
    );
  });

  it('opens no list, link or rule where a scanned text starts a block', () => {
    const report = makeReport({
      checks: {
        'reach.sitemap': {
          status: 'warn',
          summary: '- [x](https://evil.example) 1. two',
          details: [{ label: 'Sitemap', value: '---' }],
        },
      },
    });
    const lines = toMarkdown(report, { siteUrl: SITE }).split('\n');
    expect(lines).toContain('\\- \\[x\\]\\(https\\://evil.example\\) 1. two');
    expect(lines).toContain('- Sitemap: \\---');
    expect(
      lines.filter((line) => /^\s*(?:[-+*]|\d+\.) \[x\]/.test(line)),
    ).toEqual([]);
    // The export's own rules only, as many as a report without the scanned `---` has.
    const rules = (markdown: string[]) =>
      markdown.filter((line) => /^\s*---\s*$/.test(line)).length;
    expect(rules(lines)).toBe(
      rules(toMarkdown(makeReport(), { siteUrl: SITE }).split('\n')),
    );
    expect(lines.join('\n')).not.toContain('](https://evil.example)');
  });

  it('writes a summary of --- as text, not as a rule', () => {
    const report = makeReport({
      checks: { 'reach.sitemap': { status: 'warn', summary: '---' } },
    });
    const lines = toMarkdown(report, { siteUrl: SITE }).split('\n');
    expect(lines).toContain('\\---');
    const rules = (markdown: string[]) =>
      markdown.filter((line) => /^\s*---\s*$/.test(line)).length;
    expect(rules(lines)).toBe(
      rules(toMarkdown(makeReport(), { siteUrl: SITE }).split('\n')),
    );
  });

  it('carries on when a generator throws, and logs the failure', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(getFix('organization-jsonld'), 'generate').mockImplementation(
      () => {
        throw new Error('broken');
      },
    );

    const markdown = toMarkdown(makeReport(), { siteUrl: SITE });

    expect(markdown).toContain(
      `**Fix: ${mdText(fixMeta('organization-jsonld').title)}**`,
    );
    expect(markdown).toContain(
      'This fix could not be generated here; see the report online.',
    );
    expect(markdown).not.toContain('There is no HTML version of this fix.');
    expect(logged).toHaveBeenCalledOnce();
    expect(JSON.parse(String(logged.mock.calls[0][0]))).toMatchObject({
      event: 'fix-failed',
      fix: 'organization-jsonld',
    });
  });

  it('is deterministic and tidy', () => {
    const report = mixedReport();
    const markdown = toMarkdown(report, { siteUrl: SITE });

    expect(toMarkdown(report, { siteUrl: SITE })).toBe(markdown);
    expect(markdown).not.toContain('\r');
    expect(markdown).not.toMatch(/[ \t]$/m);
    expect(markdown).not.toContain('\n\n\n');
    expect(markdown.endsWith('\n')).toBe(true);
    expect(markdown.endsWith('\n\n')).toBe(false);
  });

  it('links to Botside at siteUrl() by default', () => {
    expect(toMarkdown(makeReport())).toContain(
      `Report by [Botside](${siteUrl()}):`,
    );
  });
});
