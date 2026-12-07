import { describe, expect, it } from 'vitest';
import { fixesForReport } from '@/lib/fixes/registry';
import type { AuditReport } from '@/lib/types';
import { useFixtureReports } from '@/test/helpers/fixture-reports';
import { sourceFiles, sourceStrings } from '@/test/helpers/source-strings';

/*
 * Rule U11, one voice: Botside speaks of itself as "Botside", in the third person, and of the
 * scanned page as "this page" or "this site". No string the engine, the fix kit or the
 * Markdown export can show says "we", "our" or "us".
 */

const DIRS = [
  'lib/audit',
  'lib/report',
  'lib/fixes',
  'lib/catalog',
  'lib/data',
  'lib/server',
  'lib/http',
  'lib/agents',
  'lib/explain',
];
const FILES = sourceFiles(DIRS);

// The pattern of rule U11 in `test/helpers/ui-rules.test.ts`: a whole word, not after a
// hyphen (so the `en-us` of a source URL passes).
const FIRST_PERSON =
  /(?<![\p{L}\p{N}_'-])(?:we're|we've|we'll|ours|our|Our|we|We|us)(?![\p{L}\p{N}_])/u;

// The 13 audited fixture sites of `lib/report/exports.test.ts`.
const SITES = [
  'tidewater',
  'lumen',
  'northlight',
  'fernhill',
  'loopcart',
  'guarded',
  'staging',
  'closed',
  'brightside',
  'streamed',
  'flaky',
  'catchall',
  'hostile',
] as const;

/** `file:line: text` for every string of `files` that `matches`. */
function sourceHits(
  files: readonly string[],
  matches: (text: string) => boolean,
): string[] {
  return files.flatMap((file) =>
    sourceStrings(file)
      .filter(({ text }) => matches(text))
      .map(({ text, line }) => `${file}:${line}: ${text.trim()}`),
  );
}

/** The sentences Botside writes about a report: summaries, labels, the score's reason and the fixes' words. */
function botsideSentences(report: AuditReport): string[] {
  const sentences: string[] = [];
  for (const check of report.checks) {
    sentences.push(`${check.id} summary: ${check.summary}`);
    for (const detail of check.details ?? []) {
      sentences.push(`${check.id} label: ${detail.label}`);
    }
  }
  if (report.score.reason !== null) {
    sentences.push(`score reason: ${report.score.reason}`);
  }
  for (const { fix } of fixesForReport(report)) {
    sentences.push(
      `${fix.id} title: ${fix.title}`,
      `${fix.id} why: ${fix.why}`,
    );
    for (const [platform, snippet] of Object.entries(fix.snippets)) {
      for (const caveat of snippet.caveats) {
        sentences.push(`${fix.id} ${platform} caveat: ${caveat}`);
      }
    }
  }
  return sentences;
}

describe('one voice', () => {
  it('no string of the engine or the fix kit speaks in the first person', () => {
    expect(FILES.length).toBeGreaterThan(50);
    expect(sourceHits(FILES, (text) => FIRST_PERSON.test(text))).toEqual([]);
  });

  it('names the sampled product page one way', () => {
    expect(sourceHits(FILES, (text) => /sample product/i.test(text))).toEqual(
      [],
    );
  });

  describe('live reports', () => {
    const reports = useFixtureReports(SITES);

    it('no sentence Botside writes about a fixture is in the first person', async () => {
      const hits: string[] = [];
      for (const slug of SITES) {
        const report = await reports.reportOf(slug);
        for (const sentence of botsideSentences(report)) {
          if (FIRST_PERSON.test(sentence)) hits.push(`${slug}: ${sentence}`);
        }
      }
      expect(hits).toEqual([]);
    }, 60_000);

    it.each([
      [
        'closed',
        "because this site's robots.txt does not allow BotsideBot there",
      ],
      ['flaky', 'because robots.txt could not be fetched'],
    ])(
      'says why Botside did not request the discovery files of %s',
      async (slug, why) => {
        const report = await reports.reportOf(slug);
        const check = report.checks.find(
          (candidate) => candidate.id === 'agents.discovery-files',
        );
        expect(check?.status).toBe('unknown');
        expect(check?.summary).toContain(
          `Botside did not request /llms.txt, ${why}, so`,
        );
      },
    );
  });
});
