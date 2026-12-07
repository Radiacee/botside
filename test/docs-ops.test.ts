import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { THRESHOLDS } from '@/lib/config';
import { POLICY } from '@/lib/data/policy-facts';
import { indexablePaths } from '@/lib/pages';
import { SOURCES } from '@/lib/data/sources';
import { repoPath } from '@/test/helpers/repo';

// The outlines of the three operational documents (Task 8 of the Milestone 5 plan, "The
// documents"): `SECURITY.md`, the deploy checklist and the calibration runbook. The rules
// every document keeps are in `test/docs.test.ts`; this file holds what each of the three
// must say, and ties its numbers, paths and lists to the code and to `docs/decisions.md`.

function read(file: string): string {
  return readFileSync(repoPath(file), 'utf8');
}

/** The lines of `text` outside fenced code blocks. */
function proseLines(text: string): string[] {
  let fenced = false;
  return text.split('\n').filter((line) => {
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      return false;
    }
    return !fenced;
  });
}

/** The titles of the headings of one `level` (2 for `##`), in order. */
function headings(text: string, level: number): string[] {
  const marker = `${'#'.repeat(level)} `;
  return proseLines(text)
    .filter((line) => line.startsWith(marker))
    .map((line) => line.slice(marker.length).trim());
}

/**
 * The text under the heading `title` of `level`, up to the next heading of the same level or
 * a higher one; '' when there is no such heading.
 */
function section(text: string, level: number, title: string): string {
  const lines = proseLines(text);
  const start = lines.findIndex(
    (line) => line === `${'#'.repeat(level)} ${title}`,
  );
  if (start === -1) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => {
    const hashes = /^(#+) /.exec(line)?.[1].length;
    return hashes !== undefined && hashes <= level;
  });
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

/**
 * The number of checklist items in `text`, open (`- [ ] …`) or ticked by a calibration run
 * (`- [x] …`): a ticked item is still held.
 */
function checklistItems(text: string): number {
  return text.split('\n').filter((line) => /^\s*- \[[ x]\] \S/.test(line))
    .length;
}

/** Every path in backticks that names a file or folder of the repository's code. */
function codePaths(text: string): string[] {
  return [
    ...text.matchAll(/`((?:lib|app|components|fixtures|test)\/[^`\s]*?)\/?`/g),
  ].map((match) => match[1]);
}

/** Every file under `dir` (relative to the repository), recursively. */
function filesUnder(dir: string): string[] {
  return readdirSync(repoPath(dir)).flatMap((name) => {
    const path = join(dir, name);
    return statSync(repoPath(path)).isDirectory() ? filesUnder(path) : [path];
  });
}

const isCode = (path: string) =>
  /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path);

const SECURITY = 'SECURITY.md';
const DEPLOY = 'docs/deploy.md';
const CALIBRATION = 'docs/calibration.md';

describe('SECURITY.md', () => {
  const text = read(SECURITY);

  it('has the nine sections, in order', () => {
    expect(headings(text, 2)).toEqual([
      'Reporting a vulnerability',
      'Scope',
      'The fetcher',
      'Content from scanned sites',
      'Limits',
      'Agents and the summary',
      'Logs and privacy',
      'Response headers',
      'Known limits',
    ]);
  });

  it('states the limits with the numbers of POLICY', () => {
    const flat = text.replace(/\s+/g, ' ');
    expect(flat).toContain(
      `Scans are limited to ${POLICY.scansPerClient} per address and ${POLICY.scansPerSite} per site in each ${POLICY.windowMinutes}-minute window, ${POLICY.concurrentScans} at once on one server and ${POLICY.concurrentScansPerClient} at once for one address.`,
    );
    expect(flat).toContain(
      `A scan makes at most ${POLICY.maxRequests} fetches, each following at most ${POLICY.maxRedirects} redirects, with ${POLICY.requestTimeoutSeconds} seconds for each fetch and ${POLICY.totalBudgetSeconds} seconds in all.`,
    );
    expect(flat).toContain(
      `A page is read up to ${POLICY.maxHtmlMegabytes} MB and any other file up to ${POLICY.maxAuxKilobytes} KB, after decompression.`,
    );
  });

  it('gives the other figures of POLICY as the code keeps them', () => {
    const flat = text.replace(/\s+/g, ' ');
    for (const phrase of [
      `kept for ${POLICY.cacheHours} hours`,
      `once ${POLICY.rescanCooldownSeconds} seconds have passed`,
      `kept for ${POLICY.shortCacheMinutes} minutes`,
      `${POLICY.mcpBodyKilobytes} KB per request`,
      `${POLICY.summariesPerClient} summaries in each ${POLICY.windowMinutes}-minute window`,
      `at most ${POLICY.catalogRequests} requests`,
    ]) {
      expect(flat, phrase).toContain(phrase);
    }
  });

  it('names the files of the fetcher and the specs that prove it', () => {
    const paths = codePaths(text);
    const fetcher = readdirSync(repoPath('lib/fetch'))
      .filter((name) => isCode(name))
      .map((name) => `lib/fetch/${name}`);
    expect(fetcher).toHaveLength(5);
    for (const path of [
      ...fetcher,
      'test/e2e/abuse.spec.ts',
      'test/e2e/hostile.spec.ts',
    ]) {
      expect(paths, path).toContain(path);
    }
  });

  it("says why the policy allows 'unsafe-inline', and what TRACE answers", () => {
    expect(section(text, 2, 'Response headers')).toContain("'unsafe-inline'");
    expect(section(text, 2, 'Known limits')).toContain('TRACE');
  });

  it('publishes no e-mail address for reports', () => {
    expect(section(text, 2, 'Reporting a vulnerability')).not.toMatch(/@/);
  });
});

describe('docs/deploy.md', () => {
  const text = read(DEPLOY);

  it('has the nine sections, in order', () => {
    expect(headings(text, 2)).toEqual([
      'Decide first',
      'Import the repository',
      'Environment variables',
      'Domain',
      'Firewall',
      'The summary',
      'Repository',
      'Check the deployment',
      'After launch',
    ]);
  });

  it('is a checklist of at least 25 steps', () => {
    expect(checklistItems(text)).toBeGreaterThanOrEqual(25);
  });

  // Every variable the code reads, from the code itself, so a new one fails this test until
  // the checklist and the README name it.
  const variables = [
    ...new Set(
      [
        ...filesUnder('app').filter(isCode),
        ...filesUnder('lib').filter(isCode),
        'fixtures/manifest.ts',
      ].flatMap((file) => read(file).match(/BOTSIDE_[A-Z_]+/g) ?? []),
    ),
    'AI_GATEWAY_API_KEY',
  ].sort();

  it('reads the variables from the code', () => {
    expect(variables).toEqual(
      expect.arrayContaining([
        'BOTSIDE_SITE_URL',
        'BOTSIDE_REPO_URL',
        'BOTSIDE_FIXTURE_ORIGINS',
        'BOTSIDE_PORT_OFFSET',
      ]),
    );
  });

  it.each(variables)('names %s, and so does the README', (name) => {
    expect(section(text, 2, 'Environment variables')).toContain(`\`${name}\``);
    expect(read('README.md')).toContain(`\`${name}\``);
  });

  it('gives the number of pages the sitemap lists', () => {
    expect(
      section(text, 2, 'Check the deployment').replace(/\s+/g, ' '),
    ).toContain(`${indexablePaths().length} when this checklist was written`);
  });

  it('names the suggested address, the TRACE rule and the owner choices', () => {
    expect(section(text, 2, 'Domain')).toContain('botside.daveloper.space');
    expect(section(text, 2, 'Firewall')).toContain('TRACE');
    expect(section(text, 2, 'Decide first')).toContain('`lib/config.ts`');
    expect(section(text, 2, 'Decide first')).toContain('`LICENSE`');
  });
});

describe('docs/calibration.md', () => {
  const text = read(CALIBRATION);
  const facts = section(text, 2, 'Facts to check again');
  const list = (source: string) => section(facts, 3, `From ${source}`);

  it('has its sections, in order', () => {
    expect(headings(text, 2)).toEqual([
      'When to run this',
      'The sites',
      'For each site',
      'Facts to check again',
      'Thresholds',
      'When you are done',
    ]);
    expect(headings(facts, 3)).toEqual([
      "From the spec's Appendix B",
      'From Milestone 1',
      'From Milestone 2',
      'From Milestone 3',
      'From Milestone 4',
      'From Milestone 5',
    ]);
  });

  it("holds the spec's Appendix B, with one line for every source found by search", () => {
    const searched = Object.values(SOURCES).filter(
      (source) => source.confidence === 'search',
    );
    expect(searched.length).toBeGreaterThan(0);
    expect(
      checklistItems(list("the spec's Appendix B")),
    ).toBeGreaterThanOrEqual(14 + searched.length);
    for (const [id, source] of Object.entries(SOURCES)) {
      if (source.confidence !== 'search') continue;
      expect(list("the spec's Appendix B"), id).toContain(`\`${id}\``);
    }
  });

  it('holds the five open items of Milestone 1', () => {
    expect(checklistItems(list('Milestone 1'))).toBeGreaterThanOrEqual(5);
  });

  it.each([2, 3, 4, 5])(
    'holds every item of the calibration list of Milestone %i',
    (milestone) => {
      const recorded = section(
        read('docs/decisions.md'),
        3,
        `Calibration list (Milestone ${milestone})`,
      )
        .split('\n')
        .filter((line) => line.startsWith('- ')).length;
      expect(recorded).toBeGreaterThan(0);
      expect(
        checklistItems(list(`Milestone ${milestone}`)),
      ).toBeGreaterThanOrEqual(recorded);
    },
  );

  it.each(Object.entries(THRESHOLDS))(
    'gives the threshold %s with its value',
    (key, value) => {
      const pattern = new RegExp(
        `(?<![\\d.])${String(value).replace('.', '\\.')}(?![\\d])`,
      );
      const lines = section(text, 2, 'Thresholds')
        .split('\n')
        .filter((line) => line.includes(`\`${key}\``));
      expect(
        lines.some((line) => pattern.test(line)),
        key,
      ).toBe(true);
    },
  );
});

describe('the three documents', () => {
  it.each([SECURITY, DEPLOY, CALIBRATION])(
    'name only files and folders that exist (%s)',
    (file) => {
      const missing = codePaths(read(file)).filter(
        (path) => !existsSync(repoPath(path)),
      );
      expect(missing).toEqual([]);
    },
  );
});
