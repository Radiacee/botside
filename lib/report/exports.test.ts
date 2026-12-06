import { describe, expect, it } from 'vitest';
import { AUTHOR } from '@/lib/config';
import { mdText } from '@/lib/fixes/escape';
import { fixesForReport } from '@/lib/fixes/registry';
import { PLATFORMS } from '@/lib/ids';
import type { Snippet } from '@/lib/types';
import { HOSTILE_MARKERS } from '@/test/helpers/fix-context';
import { useFixtureReports } from '@/test/helpers/fixture-reports';
import { assertSnippet } from '@/test/helpers/snippet-parsers';
import { clientEmail } from './client-email';
import { toMarkdown } from './to-markdown';

/*
 * The two exports of the live reports of the fixture sites, for every platform: size, one
 * block per fix, nothing of the hostile site's name and code blocks that parse.
 */

const SITE_URL = 'https://botside.example';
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
const HIRE_LINE = `Need a hand with these fixes? <${AUTHOR.hireUrl}>\n`;

interface Block {
  lang: string;
  code: string;
}

/** The fenced code blocks of a Markdown document, with their info strings. */
function fencedBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  let open: { ticks: string; lang: string; lines: string[] } | null = null;
  for (const line of markdown.split('\n')) {
    if (open === null) {
      const start = /^(`{3,})([a-z]*)$/.exec(line);
      if (start !== null) open = { ticks: start[1], lang: start[2], lines: [] };
    } else if (line === open.ticks) {
      blocks.push({ lang: open.lang, code: `${open.lines.join('\n')}\n` });
      open = null;
    } else {
      open.lines.push(line);
    }
  }
  expect(open).toBeNull();
  return blocks;
}

/** How many times `part` occurs in `text`. */
function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

const { reportOf } = useFixtureReports(SITES);

describe.each(SITES)('the Markdown export of %s', (slug) => {
  it.each(PLATFORMS)(
    'for %s is small, holds each fix once and ends with the hire link',
    async (platform) => {
      const report = await reportOf(slug);
      const markdown = toMarkdown(report, { platform, siteUrl: SITE_URL });

      expect(Buffer.byteLength(markdown)).toBeLessThan(100 * 1024);
      for (const { fix } of fixesForReport(report)) {
        expect(count(markdown, `**Fix: ${mdText(fix.title)}`), fix.id).toBe(1);
      }
      expect(markdown.endsWith(HIRE_LINE)).toBe(true);
    },
  );
});

describe('the exports of the hostile site', () => {
  it.each(PLATFORMS)(
    'hold no piece of the hostile name, and every code block parses, for %s',
    async (platform) => {
      const report = await reportOf('hostile');
      const markdown = toMarkdown(report, { platform, siteUrl: SITE_URL });
      for (const marker of HOSTILE_MARKERS) {
        expect(markdown).not.toContain(marker);
      }
      const blocks = fencedBlocks(markdown);
      expect(blocks.length).toBeGreaterThan(0);
      for (const { lang, code } of blocks) {
        const snippet = { kind: 'code', lang, code, caveats: [] } as Snippet;
        expect(() => assertSnippet(snippet), `${lang}: ${code}`).not.toThrow();
      }
    },
  );

  it('hold no piece of the hostile name in the client email', async () => {
    const email = clientEmail(await reportOf('hostile'), { siteUrl: SITE_URL });
    for (const marker of HOSTILE_MARKERS) {
      expect(email.subject).not.toContain(marker);
      expect(email.body).not.toContain(marker);
    }
  });
});

describe('a site with nothing to fix', () => {
  it('has no fix list in the Markdown, and the email says nothing needs fixing', async () => {
    const report = await reportOf('brightside');
    expect(toMarkdown(report, { siteUrl: SITE_URL })).not.toContain(
      '## Fix list',
    );
    expect(clientEmail(report, { siteUrl: SITE_URL }).body).toContain(
      'Nothing in the checks that count toward the score needs fixing.',
    );
  });
});

describe.each(['closed', 'flaky'])('the exports of %s', (slug) => {
  it('say that the page could not be scored', async () => {
    const report = await reportOf(slug);
    const markdown = toMarkdown(report, { siteUrl: SITE_URL });
    expect(markdown).toContain('## Score\n\n**Not assessable.**');
    expect(markdown).not.toContain(' / 100**');
    expect(clientEmail(report, { siteUrl: SITE_URL }).body).toContain(
      'It could not be scored',
    );
  });
});

describe("Tidewater's Markdown for Shopify", () => {
  it.each([
    'templates/robots.txt.liquid',
    'snippets/botside-product-jsonld.liquid',
    'snippets/botside-organization-jsonld.liquid',
  ])('holds one Liquid block for %s', async (filename) => {
    const markdown = toMarkdown(await reportOf('tidewater'), {
      platform: 'shopify',
      siteUrl: SITE_URL,
    });
    expect(count(markdown, `\n\n${mdText(filename)}\n\n\`\`\`liquid\n`)).toBe(
      1,
    );
  });
});
