import { describe, expect, it } from 'vitest';
import type { TextFileFacts } from '@/lib/types';
import { makeSnapshot } from '@/test/helpers/snapshot';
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
    expect(check.run(shopify(UNKNOWN, UNKNOWN))).toEqual({
      status: 'unknown',
      summary:
        'Botside could not check for /llms.txt or /agents.md, because the requests did not get a usable answer.',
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
