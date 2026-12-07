import { describe, expect, it } from 'vitest';
import { okFetch } from '../test/helpers/snapshot';
import { S8_WORDS } from '../test/helpers/fix-contract';
import { OWN_SITE } from './config';
import { AI_BOTS } from './data/ai-bots';
import { textFileFromFetch } from './parse/llms';
import { contentSignalsFor, isAllowed, parseRobots } from './parse/robots';
import { llmsTxt, robotsFile, sitemapEntries } from './site-files';

const SITE = 'https://botside.example';

/** The rule written out as robots.txt, by the mapping Next.js documents for `app/robots.ts`. */
function robotsText(site: string): string {
  const { rules, sitemap } = robotsFile(site);
  const groups = rules.map((rule) =>
    [
      `User-Agent: ${rule.userAgent}`,
      `Allow: ${rule.allow}`,
      ...rule.disallow.map((path) => `Disallow: ${path}`),
      ...Object.entries(rule.other).map(([name, value]) => `${name}: ${value}`),
    ].join('\n'),
  );
  return `${groups.join('\n\n')}\n\nSitemap: ${sitemap}\n`;
}

describe('robotsFile', () => {
  const file = parseRobots(robotsText(SITE));
  const tokens = [
    ...AI_BOTS.map((bot) => bot.token),
    'Googlebot',
    'BotsideBot',
  ];

  it('lets every crawler read the pages and the reports', () => {
    for (const token of tokens) {
      for (const path of [
        '/',
        '/checks/reach.fetch',
        '/report/sample/shopify-store',
        '/report?url=x',
      ]) {
        expect(isAllowed(file, token, path).allowed, `${token} ${path}`).toBe(
          true,
        );
      }
    }
  });

  it('keeps every crawler out of the API', () => {
    for (const token of tokens) {
      expect(isAllowed(file, token, '/api/audit').allowed, token).toBe(false);
    }
  });

  it("states the owner's Content-Signal choice, which allows search and AI input", () => {
    expect(robotsFile(SITE).rules[0].other).toEqual({
      'Content-Signal': OWN_SITE.contentSignal,
    });
    expect(contentSignalsFor(file, '*')).toMatchObject({
      search: 'yes',
      'ai-input': 'yes',
    });
  });

  it('names the sitemap', () => {
    expect(robotsFile(SITE).sitemap).toBe(`${SITE}/sitemap.xml`);
    expect(file.sitemaps).toEqual([`${SITE}/sitemap.xml`]);
  });
});

describe('sitemapEntries', () => {
  const date = new Date('2026-12-07T00:00:00Z');
  const entries = sitemapEntries(SITE, date);

  it('lists the 30 indexable pages once each, on the site, with the given date', () => {
    expect(entries).toHaveLength(30);
    const urls = entries.map((entry) => entry.url);
    expect(new Set(urls).size).toBe(urls.length);
    for (const { url, lastModified } of entries) {
      expect(url.startsWith(SITE)).toBe(true);
      expect(url).not.toMatch(/\/report\?|\/api\/|\/styleguide/);
      expect(lastModified).toBe(date);
    }
  });
});

describe('llmsTxt', () => {
  const text = llmsTxt(SITE);

  it('is a titled text file with 29 links', () => {
    expect(
      textFileFromFetch(okFetch(`${SITE}/llms.txt`, text, { headers: {} })),
    ).toMatchObject({ state: 'present', hasTitle: true, linkCount: 29 });
    expect(text.startsWith('# Botside\n\n> Botside fetches a web page')).toBe(
      true,
    );
  });

  it('links only to the site, with absolute URLs', () => {
    const targets = [...text.matchAll(/\]\(([^)]*)\)/g)].map((m) => m[1]);
    expect(targets).toHaveLength(29);
    for (const target of targets)
      expect(target.startsWith(`${SITE}/`) || target === SITE).toBe(true);
  });

  it('has the four sections and a line per check', () => {
    expect(text).toContain('\n## Use\n');
    expect(text).toContain('\n## How it works\n');
    expect(text).toContain('\n## For developers and agents\n');
    expect(text).toContain('\n## Checks\n');
    expect(text).toContain(`- [Scan a page](${SITE}/)`);
    expect(text).toMatch(
      /^- \[[^\]]+\]\(https:\/\/botside\.example\/checks\/reach\.fetch\): (REQUIRED|STRONG|EMERGING|UNPROVEN), \S/m,
    );
  });

  it('names the MCP endpoint once, as text and not as a link', () => {
    expect(text.split(`${SITE}/api/mcp`)).toHaveLength(2);
    expect(text).toContain(
      `- [Developers](${SITE}/developers): The JSON API and the MCP endpoint for scripts and AI coding agents. The MCP endpoint is ${SITE}/api/mcp.\n`,
    );
  });

  it('uses LF only, ends with one newline, says nothing banned and stays small', () => {
    expect(text).not.toContain('\r');
    expect(text.endsWith('\n')).toBe(true);
    expect(text.endsWith('\n\n')).toBe(false);
    for (const word of S8_WORDS) expect(text.toLowerCase()).not.toContain(word);
    expect(Buffer.byteLength(text)).toBeLessThan(20 * 1024);
  });
});
