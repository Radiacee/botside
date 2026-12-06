import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { startFixtureServer, type FixtureServer } from '@/fixtures/server';
import { CHECK_IDS, FETCH_IDS } from '@/lib/ids';
import type { SafeFetch } from '@/lib/types';
import { createFixtureFetch } from '@/test/helpers/fixture-fetch';
import { makeSnapshot } from '@/test/helpers/snapshot';
import { CHECKS, getCheck } from './registry';
import {
  runAudit,
  runAuditWithCause,
  runChecks,
  startAudit,
  type AuditDeps,
} from './run-audit';

const SELF = ['https://botside.example'];

// A site that cannot be reached: every fetch fails at once.
const unreachable: SafeFetch = async () => ({
  ok: false,
  code: 'network',
  ms: 0,
});

afterEach(() => vi.restoreAllMocks());

describe('runChecks', () => {
  it('runs every check in CHECK_IDS order, with its definition', () => {
    const s = makeSnapshot();
    const results = runChecks(s);
    expect(results.map((r) => r.id)).toEqual([...CHECK_IDS]);
    for (const r of results) {
      const { id, group, title, evidence, weight, run } = getCheck(r.id);
      expect(r).toEqual({ ...run(s), id, group, title, evidence, weight });
    }
  });

  it('turns a check that throws into an unknown result', () => {
    const s = makeSnapshot();
    const before = runChecks(s);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(getCheck('reach.sitemap'), 'run').mockImplementation(() => {
      throw new Error('broken check');
    });
    const { id, group, title, evidence, weight } = getCheck('reach.sitemap');
    expect(runChecks(s)).toEqual(
      before.map((r) =>
        r.id === id
          ? {
              id,
              group,
              title,
              evidence,
              weight,
              status: 'unknown',
              summary: 'This check could not run.',
            }
          : r,
      ),
    );
  });

  it('logs one JSON line for a check that throws: its id, the error name and a safe message', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(getCheck('read.raw-text'), 'run').mockImplementation(() => {
      throw new TypeError(
        `bad "Secret page words" at https://shop.example/p?token=abc ${'z'.repeat(400)}`,
      );
    });

    runChecks(makeSnapshot());

    expect(logged).toHaveBeenCalledTimes(1);
    const entry = JSON.parse(String(logged.mock.calls[0][0])) as Record<
      string,
      string
    >;
    expect(entry).toMatchObject({
      event: 'check-failed',
      check: 'read.raw-text',
      error: 'TypeError',
    });
    expect(
      entry.message.startsWith('bad "…" at https://shop.example/p z'),
    ).toBe(true);
    expect(entry.message.length).toBeLessThanOrEqual(200);
  });
});

describe('startAudit', () => {
  it.each([
    ['ftp://tidewater.example/', 'invalid-url'],
    ['https://exa mple.com/', 'invalid-url'],
    ['http://127.0.0.1/', 'blocked-url'],
    ['https://tidewater.example:8443/', 'blocked-url'],
    ['https://botside.example/report?url=tidewater.example', 'self-scan'],
    ['HTTPS://BOTSIDE.example//api/audit', 'self-scan'],
  ])('refuses %s as %s, before any fetch', (url, code) => {
    const fetch = vi.fn(unreachable);
    expect(startAudit(url, { fetch, selfOrigins: SELF })).toEqual({
      ok: false,
      error: { code, message: expect.any(String) },
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('collects the normalised input URL', async () => {
    const fetch = vi.fn(unreachable);
    const raw =
      ' Tidewater.EXAMPLE/products/mug?utm_source=mail&size=2#reviews ';
    const started = startAudit(raw, { fetch, selfOrigins: SELF });
    if (!started.ok) throw new Error(started.error.code);
    expect(started.input).toEqual({
      raw,
      url: 'https://tidewater.example/products/mug?size=2',
      origin: 'https://tidewater.example',
      host: 'tidewater.example',
      pathAndQuery: '/products/mug?size=2',
    });
    expect(Object.keys(started.plan.tasks)).toEqual([...FETCH_IDS]);
    expect(fetch).toHaveBeenCalledWith(
      'https://tidewater.example/robots.txt',
      expect.anything(),
    );
    expect((await started.report).url).toBe(started.input.url);
  });

  it('resolves a report even when every check throws', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const check of CHECKS) {
      vi.spyOn(check, 'run').mockImplementation(() => {
        throw new Error('broken check');
      });
    }
    const started = startAudit('https://tidewater.example/', {
      fetch: unreachable,
      selfOrigins: SELF,
    });
    if (!started.ok) throw new Error(started.error.code);
    const report = await started.report;
    expect(report.checks.map((c) => c.status)).toEqual(
      Array(CHECK_IDS.length).fill('unknown'),
    );
    expect(report.score.assessable).toBe(false);
    expect(logged).toHaveBeenCalledTimes(CHECK_IDS.length);
  });
});

describe('runAudit', () => {
  let server: FixtureServer;
  let deps: AuditDeps;

  beforeAll(async () => {
    server = await startFixtureServer({ sites: ['behaviors'] });
    deps = { fetch: createFixtureFetch(server), selfOrigins: SELF };
  });
  afterAll(() => server.close());

  it('reports on the normalised input URL, not where it redirected to', async () => {
    const audit = await runAudit(
      'https://behaviors.example/redirect-chain-3?utm_source=mail#top',
      deps,
    );
    if (!audit.ok) throw new Error(audit.error.code);
    const { report } = audit;
    expect(report.url).toBe('https://behaviors.example/redirect-chain-3');
    expect(report.checks.find((c) => c.id === 'reach.fetch')?.details).toEqual(
      expect.arrayContaining([
        { label: 'Final URL', value: 'https://behaviors.example/ok' },
      ]),
    );
  });

  it('stamps the report with the region and the time of the audit', async () => {
    const now = () => new Date('2026-12-06T09:30:00Z');
    const stamped = await runAudit('https://behaviors.example/ok', {
      ...deps,
      region: 'fra1',
      now,
    });
    const plain = await runAudit('https://behaviors.example/ok', deps);
    expect(stamped.ok && stamped.report).toMatchObject({
      region: 'fra1',
      fetchedAt: '2026-12-06T09:30:00.000Z',
    });
    expect(plain.ok && plain.report.region).toBeNull();
  });

  it('passes a refused URL on as an error result', async () => {
    expect(await runAudit('http://127.0.0.1/', deps)).toEqual({
      ok: false,
      error: { code: 'blocked-url', message: expect.any(String) },
    });
  });

  it('resolves an internal error, naming no cause, when the audit itself breaks', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const now = () => {
      throw new Error('broken clock');
    };
    const audit = await runAudit('https://behaviors.example/ok', {
      ...deps,
      now,
    });
    expect(audit).toEqual({
      ok: false,
      error: { code: 'internal', message: expect.any(String) },
    });
    expect(JSON.stringify(audit)).not.toContain('broken clock');
    // The cause is logged on the server, on one line.
    expect(logged).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(logged.mock.calls[0][0]))).toEqual({
      event: 'audit-failed',
      error: 'Error',
      message: 'broken clock',
    });
  });

  it('hands the cause of an internal error to its caller beside the result, for logging only', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const now = () => {
      throw new Error('broken clock');
    };
    const broken = await runAuditWithCause('https://behaviors.example/ok', {
      ...deps,
      now,
    });
    expect(broken).toEqual({
      result: {
        ok: false,
        error: {
          code: 'internal',
          message: 'The audit could not be completed.',
        },
      },
      cause: 'Error: broken clock',
    });

    const fine = await runAuditWithCause('https://behaviors.example/ok', deps);
    expect(fine.result.ok).toBe(true);
    expect(fine).not.toHaveProperty('cause');
  });
});
