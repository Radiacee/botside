import { describe, expect, it } from 'vitest';
import type { FetchResult, Snapshot, TextFileFacts } from '@/lib/types';
import { failFetch, makeSnapshot } from '@/test/helpers/snapshot';
import { check } from './agents-discovery-files';

const PRESENT: TextFileFacts = {
  state: 'present',
  hasTitle: true,
  linkCount: 14,
  bytes: 2150,
};
const ABSENT: TextFileFacts = {
  state: 'absent',
  hasTitle: false,
  linkCount: 0,
  bytes: 0,
};
const UNKNOWN: TextFileFacts = { ...ABSENT, state: 'unknown' };

// A site off Shopify, where only llms.txt is fetched.
function site(llms: TextFileFacts) {
  return makeSnapshot({ llms });
}

// A Shopify store, where agents.md is fetched as well.
function shopify(llms: TextFileFacts, agentsMd: TextFileFacts) {
  return makeSnapshot({
    siteType: 'store',
    detection: { platform: 'shopify' },
    llms,
    agentsMd,
  });
}

describe('agents.discovery-files', () => {
  it('is unknown when llms.txt could not be checked off Shopify', () => {
    expect(check.run(site(UNKNOWN))).toEqual({
      status: 'unknown',
      summary:
        'Botside could not check for /llms.txt, because the request did not get a usable answer.',
    });
  });

  it('is unknown when neither file could be checked on Shopify', () => {
    const s = shopify(UNKNOWN, UNKNOWN);
    // Both files were requested: agents.md has a record of its own.
    s.records.agentsMd = {
      id: 'agentsMd',
      url: 'https://healthy.example/agents.md',
      result: failFetch('timeout'),
    };
    expect(check.run(s)).toEqual({
      status: 'unknown',
      summary:
        'Botside could not check for /llms.txt or /agents.md, because the requests did not get a usable answer.',
    });
  });

  describe('files that were never requested', () => {
    const ORIGIN = 'https://healthy.example';
    const disallowed = (path: string): FetchResult => ({
      ok: false,
      code: 'robots-disallowed',
      url: `${ORIGIN}${path}`,
      ms: 0,
    });
    const BUDGET: FetchResult = { ok: false, code: 'budget-exceeded', ms: 0 };

    // `snapshot` with the llms.txt and agents.md records holding these results (no record
    // when undefined).
    function withRecords(
      snapshot: Snapshot,
      llms: FetchResult | undefined,
      agentsMd?: FetchResult,
    ): Snapshot {
      const records = { ...snapshot.records };
      delete records.llms;
      delete records.agentsMd;
      if (llms !== undefined) {
        records.llms = { id: 'llms', url: `${ORIGIN}/llms.txt`, result: llms };
      }
      if (agentsMd !== undefined) {
        records.agentsMd = {
          id: 'agentsMd',
          url: `${ORIGIN}/agents.md`,
          result: agentsMd,
        };
      }
      return { ...snapshot, records };
    }

    it.each<[string, FetchResult | undefined, string]>([
      ['no record', undefined, ''],
      [
        'a call the budget refused',
        BUDGET,
        ', because the scan reached its time or request limit first',
      ],
      [
        'a URL robots.txt disallows',
        disallowed('/llms.txt'),
        ", because this site's robots.txt does not allow BotsideBot there",
      ],
    ])('says Botside did not request /llms.txt (%s)', (_, result, why) => {
      expect(check.run(withRecords(site(UNKNOWN), result))).toEqual({
        status: 'unknown',
        summary: `Botside did not request /llms.txt${why}, so it cannot tell whether this site publishes it.`,
      });
    });

    it('says why when robots.txt could not be fetched', () => {
      const s = withRecords(site(UNKNOWN), disallowed('/llms.txt'));
      s.robots = { state: 'unreachable', file: null };
      s.records.robots = {
        id: 'robots',
        url: `${ORIGIN}/robots.txt`,
        result: failFetch('timeout'),
      };
      expect(check.run(s).summary).toBe(
        'Botside did not request /llms.txt, because robots.txt could not be fetched, so it cannot tell whether this site publishes it.',
      );
    });

    it('gives the reason both files share on Shopify', () => {
      const s = withRecords(
        shopify(UNKNOWN, UNKNOWN),
        disallowed('/llms.txt'),
        disallowed('/agents.md'),
      );
      expect(check.run(s)).toEqual({
        status: 'unknown',
        summary:
          "Botside did not request /llms.txt or /agents.md, because this site's robots.txt does not allow BotsideBot there, so it cannot tell whether this site publishes them.",
      });
    });

    it('gives no reason when the two files have different ones', () => {
      const s = withRecords(
        shopify(UNKNOWN, UNKNOWN),
        disallowed('/llms.txt'),
        BUDGET,
      );
      expect(check.run(s)).toEqual({
        status: 'unknown',
        summary:
          'Botside did not request /llms.txt or /agents.md, so it cannot tell whether this site publishes them.',
      });
    });

    it('names only the file it requested, then the one it did not', () => {
      const s = withRecords(
        shopify(UNKNOWN, UNKNOWN),
        failFetch('timeout'),
        BUDGET,
      );
      expect(check.run(s)).toEqual({
        status: 'unknown',
        summary:
          'Botside could not check for /llms.txt, because the request did not get a usable answer, and it did not request /agents.md.',
      });
    });

    it('names the requested file first in the reverse mix', () => {
      const s = withRecords(
        shopify(UNKNOWN, UNKNOWN),
        disallowed('/llms.txt'),
        failFetch('network'),
      );
      expect(check.run(s)).toEqual({
        status: 'unknown',
        summary:
          'Botside could not check for /agents.md, because the request did not get a usable answer, and it did not request /llms.txt.',
      });
    });

    it('keeps the plural sentence when both files were requested', () => {
      const s = withRecords(
        shopify(UNKNOWN, UNKNOWN),
        failFetch('timeout'),
        failFetch('timeout'),
      );
      expect(check.run(s).summary).toBe(
        'Botside could not check for /llms.txt or /agents.md, because the requests did not get a usable answer.',
      );
    });

    it('keeps the usable-answer sentence for a request that timed out', () => {
      expect(
        check.run(withRecords(site(UNKNOWN), failFetch('timeout'))).summary,
      ).toBe(
        'Botside could not check for /llms.txt, because the request did not get a usable answer.',
      );
    });
  });

  it('names the file it found, with its format', () => {
    expect(check.run(site(PRESENT))).toEqual({
      status: 'info',
      summary: 'This site publishes /llms.txt.',
      details: [
        {
          label: '/llms.txt',
          value: 'Found: 2.1 KB, starts with a title, 14 links',
        },
      ],
    });
  });

  it('describes a file without a title or links', () => {
    const result = check.run(
      site({ state: 'present', hasTitle: false, linkCount: 1, bytes: 300 }),
    );
    expect(result.details).toEqual([
      { label: '/llms.txt', value: 'Found: 300 bytes, no title line, 1 link' },
    ]);
  });

  it('marks the files Shopify serves as handled by the platform', () => {
    expect(check.run(shopify(PRESENT, PRESENT))).toEqual({
      status: 'info',
      summary:
        'Found /llms.txt and /agents.md, which Shopify serves for this store.',
      details: [
        {
          label: '/llms.txt',
          value: 'Found: 2.1 KB, starts with a title, 14 links',
        },
        {
          label: '/agents.md',
          value: 'Found: 2.1 KB, starts with a title, 14 links',
        },
      ],
      handledByPlatform: true,
    });
  });

  it('counts a file found even when the other could not be checked', () => {
    expect(check.run(shopify(UNKNOWN, PRESENT))).toMatchObject({
      status: 'info',
      summary: 'Found /agents.md, which Shopify serves for this store.',
      details: [
        { label: '/llms.txt', value: 'Could not be checked' },
        {
          label: '/agents.md',
          value: 'Found: 2.1 KB, starts with a title, 14 links',
        },
      ],
      handledByPlatform: true,
    });
  });

  it('says a missing llms.txt is optional and rarely fetched, and offers the fix', () => {
    expect(check.run(site(ABSENT))).toEqual({
      status: 'info',
      summary:
        'No /llms.txt was found; it is optional, and studies found most llms.txt files are never fetched by AI crawlers.',
      details: [{ label: '/llms.txt', value: 'Not found' }],
      fixIds: ['agents-files'],
    });
  });

  it('says both files are optional when Shopify serves neither', () => {
    expect(check.run(shopify(ABSENT, ABSENT))).toEqual({
      status: 'info',
      summary:
        'Neither /llms.txt nor /agents.md was found; both are optional, and studies found most llms.txt files are never fetched by AI crawlers.',
      details: [
        { label: '/llms.txt', value: 'Not found' },
        { label: '/agents.md', value: 'Not found' },
      ],
      fixIds: ['agents-files'],
    });
  });

  it('reports a missing file when the other could not be checked', () => {
    expect(check.run(shopify(ABSENT, UNKNOWN))).toEqual({
      status: 'info',
      summary:
        'No /llms.txt was found; it is optional, and studies found most llms.txt files are never fetched by AI crawlers.',
      details: [
        { label: '/llms.txt', value: 'Not found' },
        { label: '/agents.md', value: 'Could not be checked' },
      ],
      fixIds: ['agents-files'],
    });
  });

  it('is not handled by the platform off Shopify', () => {
    const s = makeSnapshot({
      detection: { platform: 'webflow' },
      llms: PRESENT,
    });
    expect(check.run(s).handledByPlatform).toBeUndefined();
  });
});
