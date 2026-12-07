import { chromium, expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { APP_ORIGIN } from '../../fixtures/manifest';

// Lighthouse scores the build of `pnpm test:launch` on two static pages, with its defaults
// (mobile form factor, simulated throttling), in the four categories below. Each must score
// 95 or more. Performance is simulated from one trace and moves by a point or two between
// runs, so it alone is measured again when it falls short, at most RUNS times, and the best
// run counts; the other three hold in every run. A local check only: CI does not run it.
//
// Fallback (see "The self-audit" in the Milestone 5 plan): if the CLI cannot start the
// pre-installed Chromium, this spec gives way to one that measures the same pages with
// Playwright alone (largest contentful paint under 2.5 s, cumulative layout shift under 0.1
// and total blocking time under 200 ms from PerformanceObserver, under CDP throttling of 4x
// CPU and a slow 4G network; no axe violations; a title, a meta description, a canonical
// link and no noindex), and the lighthouse dependency is removed again.

const run = promisify(execFile);

const PAGES = ['/', '/report/sample/shopify-store'];
const CATEGORIES = [
  'performance',
  'accessibility',
  'best-practices',
  'seo',
] as const;
type Category = (typeof CATEGORIES)[number];
type Scores = Record<Category, number>;
const MIN_SCORE = 95;
const RUNS = 3;
const CLI_TIMEOUT_MS = 120_000;

interface LighthouseResult {
  runtimeError?: { code: string; message: string };
  categories: Record<Category, { score: number | null }>;
}

/** One Lighthouse run of `path`: its four scores, out of 100. */
async function lighthouse(path: string): Promise<Scores> {
  const folder = await mkdtemp(join(tmpdir(), 'botside-lighthouse-'));
  try {
    const output = join(folder, 'report.json');
    await run(
      'pnpm',
      [
        'exec',
        'lighthouse',
        APP_ORIGIN + path,
        '--chrome-flags=--headless=new --no-sandbox',
        `--only-categories=${CATEGORIES.join(',')}`,
        '--output=json',
        `--output-path=${output}`,
        '--quiet',
      ],
      {
        env: { ...process.env, CHROME_PATH: chromium.executablePath() },
        timeout: CLI_TIMEOUT_MS,
      },
    );
    const result = JSON.parse(
      await readFile(output, 'utf8'),
    ) as LighthouseResult;
    expect(result.runtimeError, path).toBeUndefined();
    const scores = {} as Scores;
    for (const category of CATEGORIES) {
      scores[category] = Math.round(
        (result.categories[category].score ?? 0) * 100,
      );
    }
    return scores;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

for (const path of PAGES) {
  test(`Lighthouse scores ${path} ${MIN_SCORE} or more`, async () => {
    test.setTimeout(RUNS * CLI_TIMEOUT_MS + 30_000);
    const runs: Scores[] = [];
    while (runs.length < RUNS) {
      const scores = await lighthouse(path);
      runs.push(scores);
      for (const category of CATEGORIES) {
        if (category === 'performance') continue;
        expect(scores[category], `${path} ${category}`).toBeGreaterThanOrEqual(
          MIN_SCORE,
        );
      }
      if (scores.performance >= MIN_SCORE) break;
    }
    const performance = Math.max(...runs.map((scores) => scores.performance));
    const last = runs[runs.length - 1];
    const description = `${path}: performance ${performance}, accessibility ${last.accessibility}, best practices ${last['best-practices']}, SEO ${last.seo} (${runs.length} run${runs.length === 1 ? '' : 's'}; performance per run ${runs.map((scores) => scores.performance).join(', ')})`;
    test.info().annotations.push({ type: 'lighthouse', description });
    console.log(`Lighthouse ${description}`);
    expect(performance, `${path} performance`).toBeGreaterThanOrEqual(
      MIN_SCORE,
    );
  });
}
