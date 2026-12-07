import robotsParser from 'robots-parser';
import { describe, expect, it } from 'vitest';
import type { FetchErrorCode, FetchOk, RobotsState } from '@/lib/types';
import { timed } from '@/test/helpers/hostile-html';
import { failFetch, okFetch } from '@/test/helpers/snapshot';
import {
  contentSignalsFor,
  isAllowed,
  parseRobots,
  robotsFromFetch,
} from './robots';

const ORIGIN = 'https://shop.example';
const LIMIT = 512 * 1024;

function allowed(text: string, agent: string, path: string): boolean {
  return isAllowed(parseRobots(text), agent, path).allowed;
}

/* robots.txt texts shared by the explicit tests and the differential test */

// A Shopify-style default group, and a group that shuts GPTBot out.
const SHOP = [
  'User-agent: *',
  'Disallow: /policies/',
  'Allow: /policies/shipping$',
  '',
  'User-agent: GPTBot',
  'Disallow: /',
  '',
].join('\n');

// RFC 9309 §5.1.
const RFC_SIMPLE = [
  'User-Agent: *',
  'Disallow: *.gif$',
  'Disallow: /example/',
  'Allow: /publications/',
  '',
  'User-Agent: foobot',
  'Disallow:/',
  'Allow:/example/page.html',
  'Allow:/example/allowed.gif',
  '',
  'User-Agent: barbot',
  'User-Agent: bazbot',
  'Disallow: /example/page.html',
  '',
  'User-Agent: quxbot',
  '',
].join('\n');

// RFC 9309 §5.2.
const RFC_LONGEST = [
  'User-Agent: foobot',
  'Allow: /example/page/',
  'Disallow: /example/page/disallowed.gif',
].join('\n');

// RFC 9309 §2.2.1: two groups for the same agent.
const MERGED = [
  'User-agent: ExampleBot',
  'Disallow: /foo',
  'Disallow: /bar',
  '',
  'User-agent: ExampleBot',
  'Disallow: /baz',
].join('\n');

const SPECIFIC = [
  'User-agent: *',
  'Disallow: /',
  '',
  'User-agent: Googlebot',
  'Allow: /',
  'Disallow: /search',
].join('\n');

const IMAGE_ONLY = 'User-agent: Googlebot-Image\nDisallow: /\n';

// Blank lines and other records sit between the user-agent lines of one group.
const SPLIT_AGENTS = [
  'User-agent: a',
  'Crawl-delay: 5',
  '',
  'User-agent: b',
  'Content-Signal: ai-train=no',
  'Disallow: /x',
].join('\n');

const VERSIONED = 'User-agent: Googlebot/2.1\nDisallow: /private\n';

const EARLY_RULE = 'Disallow: /early\nUser-agent: *\nDisallow: /late\n';

const PATTERNS = [
  'User-agent: *',
  'Disallow: /*.json',
  'Disallow: /*/print/*.pdf$',
  'Disallow: /*.gif$',
  'Disallow: /tmp*tmp$',
  'Disallow: /exact$',
  'Disallow: /price$list',
  'Disallow: /Private',
  'Disallow: /*?sort=',
  'Allow: /dir/',
  'Disallow: /dir*',
  'Disallow: /tag*',
  'Allow: /tag/',
].join('\n');

const EMPTY_DISALLOW = 'User-agent: *\nDisallow:\n';

const ENCODED = [
  'User-agent: *',
  'Disallow: /café',
  'Disallow: /men%c3%bc',
  'Disallow: /%7Euser/',
  'Disallow: /foo/bar/baz',
  'Disallow: /a%2Fb',
].join('\n');

const FORMATTED = [
  '\uFEFFUser-agent: * # every crawler',
  '# Rules for shop.example',
  '',
  'Crawl-delay: 10',
  'Disallow: /cart # no carts',
  'Host: shop.example',
  'A line without a colon',
  '',
  'Disallow: /checkout',
  '',
].join('\r\n');

const CLOSED = 'User-agent: *\nDisallow: /\n';

const SIGNALS = [
  'Content-Signal: stray=yes',
  'User-agent: *',
  'Content-Signal: search=yes, ai-input=yes, ai-train=no',
  'Allow: /',
  '',
  'User-agent: CCBot',
  'Content-Signal: ai-train=no',
  'Content-Signal: AI-Train=No, search=yes, junk, =no',
  'Disallow: /',
  '',
  'User-agent: Amazonbot',
  'Disallow: /private/',
].join('\n');

// A * group that holds only a Content-Signal line. Another record never ends a group's
// user-agent lines (RFC 9309 §2.2.4), so the GPTBot line joins the * group.
const SIGNAL_ONLY = [
  'User-agent: *',
  'Content-Signal: ai-train=no',
  '',
  'User-agent: GPTBot',
  'Disallow: /',
].join('\n');

describe('parseRobots', () => {
  it('lets consecutive user-agent lines share one group', () => {
    expect(parseRobots('User-agent: a\nUser-agent: b\nDisallow: /x\n')).toEqual(
      {
        groups: [
          {
            userAgents: ['a', 'b'],
            rules: [{ type: 'disallow', path: '/x' }],
            contentSignals: {},
          },
        ],
        sitemaps: [],
      },
    );
  });

  it('starts a new group at a user-agent line that follows a rule', () => {
    expect(parseRobots(SHOP).groups).toEqual([
      {
        userAgents: ['*'],
        rules: [
          { type: 'disallow', path: '/policies/' },
          { type: 'allow', path: '/policies/shipping$' },
        ],
        contentSignals: {},
      },
      {
        userAgents: ['GPTBot'],
        rules: [{ type: 'disallow', path: '/' }],
        contentSignals: {},
      },
    ]);
  });

  it('keeps the user-agent lines of a group together across blank lines and other records', () => {
    expect(parseRobots(SPLIT_AGENTS).groups).toEqual([
      {
        userAgents: ['a', 'b'],
        rules: [{ type: 'disallow', path: '/x' }],
        contentSignals: { 'ai-train': 'no' },
      },
    ]);
  });

  it('reads the product token from a user-agent value', () => {
    expect(parseRobots(VERSIONED).groups[0].userAgents).toEqual(['Googlebot']);
  });

  it('tolerates a BOM, CRLF line endings, comments, unknown directives and blank lines', () => {
    expect(parseRobots(FORMATTED)).toEqual({
      groups: [
        {
          userAgents: ['*'],
          rules: [
            { type: 'disallow', path: '/cart' },
            { type: 'disallow', path: '/checkout' },
          ],
          contentSignals: {},
        },
      ],
      sitemaps: [],
    });
  });

  it('splits lines on a lone CR', () => {
    expect(
      parseRobots('User-agent: *\rDisallow: /x\r').groups[0].rules,
    ).toEqual([{ type: 'disallow', path: '/x' }]);
  });

  it('ignores rules that precede every user-agent line', () => {
    expect(parseRobots(EARLY_RULE).groups).toEqual([
      {
        userAgents: ['*'],
        rules: [{ type: 'disallow', path: '/late' }],
        contentSignals: {},
      },
    ]);
  });

  it('collects Sitemap lines in order from anywhere in the file', () => {
    const file = parseRobots(
      [
        'Sitemap: https://shop.example/sitemap.xml',
        'User-agent: *',
        'sitemap: https://shop.example/products.xml',
        'Disallow: /cart',
        '',
        'SITEMAP:https://shop.example/blog.xml # the blog',
      ].join('\n'),
    );
    expect(file.sitemaps).toEqual([
      'https://shop.example/sitemap.xml',
      'https://shop.example/products.xml',
      'https://shop.example/blog.xml',
    ]);
    expect(file.groups).toEqual([
      {
        userAgents: ['*'],
        rules: [{ type: 'disallow', path: '/cart' }],
        contentSignals: {},
      },
    ]);
  });

  it('parses Content-Signal lines into their group', () => {
    const file = parseRobots(SIGNALS);
    expect(file.groups.map((group) => group.contentSignals)).toEqual([
      // The line before the first group belongs to no group and is ignored.
      { search: 'yes', 'ai-input': 'yes', 'ai-train': 'no' },
      // Later lines override earlier keys. Keys are lower-cased, values kept as
      // written, and a pair without both a key and a value is skipped.
      { 'ai-train': 'No', search: 'yes' },
      {},
    ]);
  });

  it('parses only the first 512 KB', () => {
    const head = 'User-agent: *\nDisallow: /early\n#';
    const edge = '\nDisallow: /edge';
    const text = `${head}${'x'.repeat(LIMIT - head.length - edge.length)}${edge}\nDisallow: /late\n`;
    expect(parseRobots(text).groups[0].rules).toEqual([
      { type: 'disallow', path: '/early' },
      { type: 'disallow', path: '/edge' },
    ]);
  });

  it('measures the 512 KB limit in UTF-8 bytes', () => {
    // 300 Ki characters, 600 KiB.
    const text = `User-agent: *\n#${'é'.repeat(300 * 1024)}\nDisallow: /late\n`;
    expect(parseRobots(text).groups[0].rules).toEqual([]);
  });
});

describe('isAllowed', () => {
  it('evaluates the example from the brief', () => {
    const file = parseRobots(SHOP);
    expect(
      isAllowed(file, 'Googlebot', '/policies/refund-policy').allowed,
    ).toBe(false);
    expect(isAllowed(file, 'Googlebot', '/policies/shipping').allowed).toBe(
      true,
    );
    expect(isAllowed(file, 'gptbot', '/').allowed).toBe(false);
    expect(isAllowed(file, 'BotsideBot', '/products/x')).toEqual({
      allowed: true,
      group: '*',
      rule: null,
    });
    expect(isAllowed(null, 'Googlebot', '/').allowed).toBe(true);
  });

  it('allows everything without a file', () => {
    expect(isAllowed(null, 'Googlebot', '/')).toEqual({
      allowed: true,
      group: null,
      rule: null,
    });
  });

  it('reports the matched group as written and the deciding rule', () => {
    const file = parseRobots(SHOP);
    expect(isAllowed(file, 'gptbot', '/products/x')).toEqual({
      allowed: false,
      group: 'GPTBot',
      rule: '/',
    });
    expect(isAllowed(file, 'Googlebot', '/policies/shipping')).toEqual({
      allowed: true,
      group: '*',
      rule: '/policies/shipping$',
    });
  });

  describe('grouping', () => {
    it('applies the rules of a multi-agent group to each of its agents', () => {
      expect(allowed(RFC_SIMPLE, 'barbot', '/example/page.html')).toBe(false);
      expect(allowed(RFC_SIMPLE, 'bazbot', '/example/page.html')).toBe(false);
      expect(allowed(SPLIT_AGENTS, 'a', '/x')).toBe(false);
      expect(allowed(SPLIT_AGENTS, 'b', '/x')).toBe(false);
    });

    it('merges the groups that name the same agent', () => {
      const file = parseRobots(MERGED);
      expect(isAllowed(file, 'ExampleBot', '/foo').allowed).toBe(false);
      expect(isAllowed(file, 'ExampleBot', '/bar').allowed).toBe(false);
      expect(isAllowed(file, 'ExampleBot', '/baz')).toEqual({
        allowed: false,
        group: 'ExampleBot',
        rule: '/baz',
      });
      expect(isAllowed(file, 'ExampleBot', '/qux').allowed).toBe(true);
    });

    it('matches the agent case-insensitively', () => {
      expect(isAllowed(parseRobots(SPECIFIC), 'GOOGLEBOT', '/search')).toEqual({
        allowed: false,
        group: 'Googlebot',
        rule: '/search',
      });
      expect(allowed(SHOP, 'GPTBOT', '/')).toBe(false);
    });

    it('prefers a group naming the agent over the * group', () => {
      expect(isAllowed(parseRobots(SPECIFIC), 'Googlebot', '/')).toEqual({
        allowed: true,
        group: 'Googlebot',
        rule: '/',
      });
      expect(isAllowed(parseRobots(SPECIFIC), 'BotsideBot', '/')).toEqual({
        allowed: false,
        group: '*',
        rule: '/',
      });
    });

    it('matches the agent as a whole token', () => {
      expect(isAllowed(parseRobots(SPECIFIC), 'Googlebot-Image', '/')).toEqual({
        allowed: false,
        group: '*',
        rule: '/',
      });
      expect(allowed(IMAGE_ONLY, 'Googlebot-Image', '/photo.jpg')).toBe(false);
    });

    it('allows everything when no group matches and there is no * group', () => {
      expect(
        isAllowed(parseRobots(IMAGE_ONLY), 'Googlebot', '/photo.jpg'),
      ).toEqual({ allowed: true, group: null, rule: null });
    });

    it('allows everything to an agent whose own group has no rules', () => {
      expect(
        isAllowed(parseRobots(RFC_SIMPLE), 'quxbot', '/example/x'),
      ).toEqual({ allowed: true, group: 'quxbot', rule: null });
      expect(allowed(RFC_SIMPLE, 'quxbot', '/a.gif')).toBe(true);
    });

    it('matches a user-agent value that carries a version', () => {
      expect(allowed(VERSIONED, 'Googlebot', '/private')).toBe(false);
    });

    it('ignores rules outside any group', () => {
      expect(allowed(EARLY_RULE, 'Googlebot', '/early')).toBe(true);
      expect(allowed(EARLY_RULE, 'Googlebot', '/late')).toBe(false);
    });

    it('merges a * group that holds only a Content-Signal line with the next group', () => {
      const file = parseRobots(SIGNAL_ONLY);
      expect(file.groups).toEqual([
        {
          userAgents: ['*', 'GPTBot'],
          rules: [{ type: 'disallow', path: '/' }],
          contentSignals: { 'ai-train': 'no' },
        },
      ]);
      // So the rule written for GPTBot shuts out every crawler, as RFC 9309 says.
      expect(isAllowed(file, 'BotsideBot', '/')).toEqual({
        allowed: false,
        group: '*',
        rule: '/',
      });
      expect(contentSignalsFor(file, 'GPTBot')).toEqual({ 'ai-train': 'no' });
    });

    // robots-parser reads every value that starts with * as *, so this case stays out of
    // the differential set. Like Google's parser, this one reads * only alone or before
    // whitespace, and otherwise the leading run of letters, _ and -, of which *foo has none.
    it('lets a user-agent value such as *foo name no crawler', () => {
      const file = parseRobots('User-agent: *foo\nDisallow: /\n');
      expect(file.groups[0].userAgents).toEqual([]);
      for (const agent of ['Googlebot', 'foo']) {
        expect(isAllowed(file, agent, '/')).toEqual({
          allowed: true,
          group: null,
          rule: null,
        });
      }
    });
  });

  describe('matching', () => {
    it('lets the longest matching rule win', () => {
      expect(
        isAllowed(
          parseRobots(RFC_LONGEST),
          'foobot',
          '/example/page/disallowed.gif',
        ),
      ).toEqual({
        allowed: false,
        group: 'foobot',
        rule: '/example/page/disallowed.gif',
      });
      expect(allowed(RFC_LONGEST, 'foobot', '/example/page/other.gif')).toBe(
        true,
      );
      expect(allowed(RFC_SIMPLE, 'foobot', '/example/page.html')).toBe(true);
      expect(allowed(RFC_SIMPLE, 'foobot', '/publications/x')).toBe(false);
    });

    it('lets allow win over disallow at equal length', () => {
      expect(isAllowed(parseRobots(PATTERNS), 'Googlebot', '/dir/x')).toEqual({
        allowed: true,
        group: '*',
        rule: '/dir/',
      });
      expect(allowed(PATTERNS, 'Googlebot', '/directory')).toBe(false);
      // The same with the disallow rule written first.
      expect(isAllowed(parseRobots(PATTERNS), 'Googlebot', '/tag/x')).toEqual({
        allowed: true,
        group: '*',
        rule: '/tag/',
      });
      expect(allowed(PATTERNS, 'Googlebot', '/tags')).toBe(false);
    });

    it('lets * match any run of characters', () => {
      expect(allowed(PATTERNS, 'Googlebot', '/data/feed.json')).toBe(false);
      expect(allowed(PATTERNS, 'Googlebot', '/data/feed.json?v=2')).toBe(false);
      expect(allowed(PATTERNS, 'Googlebot', '/data/feed.jso')).toBe(true);
      expect(allowed(RFC_SIMPLE, 'otherbot', '/images/a.gif')).toBe(false);
      expect(allowed(PATTERNS, 'Googlebot', '/docs/print/guide.pdf')).toBe(
        false,
      );
      expect(allowed(PATTERNS, 'Googlebot', '/docs/guide.pdf')).toBe(true);
    });

    it('anchors a rule at the end of the path with a trailing $', () => {
      expect(allowed(PATTERNS, 'Googlebot', '/a/b.gif')).toBe(false);
      expect(allowed(PATTERNS, 'Googlebot', '/a/b.gif?x=1')).toBe(true);
      expect(allowed(PATTERNS, 'Googlebot', '/exact')).toBe(false);
      expect(allowed(PATTERNS, 'Googlebot', '/exact/')).toBe(true);
      expect(allowed(PATTERNS, 'Googlebot', '/docs/print/guide.pdf?x')).toBe(
        true,
      );
      expect(allowed(SHOP, 'Googlebot', '/policies/shipping-policy')).toBe(
        false,
      );
    });

    it('never lets the text around a * overlap', () => {
      expect(allowed(PATTERNS, 'Googlebot', '/tmp')).toBe(true);
      expect(allowed(PATTERNS, 'Googlebot', '/tmp/cache.tmp')).toBe(false);
    });

    it('treats a $ inside a rule as a plain character', () => {
      expect(allowed(PATTERNS, 'Googlebot', '/price$list')).toBe(false);
      expect(allowed(PATTERNS, 'Googlebot', '/price')).toBe(true);
    });

    it('matches the query string too', () => {
      expect(allowed(PATTERNS, 'Googlebot', '/products?sort=asc')).toBe(false);
      expect(allowed(PATTERNS, 'Googlebot', '/products')).toBe(true);
    });

    it('allows everything under an empty Disallow', () => {
      expect(isAllowed(parseRobots(EMPTY_DISALLOW), 'Googlebot', '/')).toEqual({
        allowed: true,
        group: '*',
        rule: null,
      });
    });

    it('matches paths case-sensitively', () => {
      expect(allowed(PATTERNS, 'Googlebot', '/Private/x')).toBe(false);
      expect(allowed(PATTERNS, 'Googlebot', '/private/x')).toBe(true);
    });

    it('matches percent-encoded and literal forms of the same character', () => {
      expect(allowed(ENCODED, 'Googlebot', '/caf%C3%A9')).toBe(false);
      expect(allowed(ENCODED, 'Googlebot', '/café')).toBe(false);
      expect(allowed(ENCODED, 'Googlebot', '/men%C3%BC')).toBe(false);
      expect(allowed(ENCODED, 'Googlebot', '/menü')).toBe(false);
      expect(allowed(ENCODED, 'Googlebot', '/~user/notes')).toBe(false);
      expect(allowed(ENCODED, 'Googlebot', '/%7euser/notes')).toBe(false);
      // RFC 9309 table 1: an escaped unreserved character is the character itself.
      expect(allowed(ENCODED, 'Googlebot', '/foo/bar/%62%61%7A')).toBe(false);
      expect(allowed(ENCODED, 'Googlebot', '/cafe')).toBe(true);
    });

    it('keeps an escaped reserved character apart from the character itself', () => {
      expect(allowed(ENCODED, 'Googlebot', '/a%2fb')).toBe(false);
      expect(allowed(ENCODED, 'Googlebot', '/a/b')).toBe(true);
    });

    it('always allows /robots.txt', () => {
      expect(
        isAllowed(parseRobots(CLOSED), 'Googlebot', '/robots.txt'),
      ).toEqual({ allowed: true, group: '*', rule: null });
    });

    it('applies rules written around a BOM, CRLF line endings and comments', () => {
      expect(isAllowed(parseRobots(FORMATTED), 'Googlebot', '/cart')).toEqual({
        allowed: false,
        group: '*',
        rule: '/cart',
      });
      expect(allowed(FORMATTED, 'Googlebot', '/checkout/step-1')).toBe(false);
      expect(allowed(FORMATTED, 'Googlebot', '/')).toBe(true);
    });
  });

  describe('on hostile input', () => {
    // 1,200 rules of 200 `*a` wildcards each, 494 KB: about as much as the fetcher reads.
    const RULE = `/${'*a'.repeat(200)}`;
    const WILDCARDS = [
      'User-agent: *',
      ...Array.from({ length: 1_200 }, () => `Disallow: ${RULE}`),
    ].join('\n');
    // Long, and matched by no rule, so every question goes through all of them.
    const PATH = `/${'b'.repeat(2_001)}`;

    it("answers an audit's questions about 494 KB of wildcard rules in under 500 ms", () => {
      expect(WILDCARDS.length).toBeGreaterThan(490_000);
      expect(PATH).toHaveLength(2_002);
      const file = parseRobots(WILDCARDS);
      // An audit asks about one file some fifty times.
      const { result: verdicts, ms } = timed(() =>
        Array.from({ length: 60 }, () => isAllowed(file, 'GPTBot', PATH)),
      );
      expect(verdicts[59]).toEqual({ allowed: true, group: '*', rule: null });
      expect(isAllowed(file, 'GPTBot', `/${'a'.repeat(2_001)}`)).toEqual({
        allowed: false,
        group: '*',
        rule: RULE,
      });
      expect(ms).toBeLessThan(500);
    });
  });

  // Cases where robots-parser 3.1.2 departs from RFC 9309. The RFC wins, so they stay
  // out of the differential set below.
  describe('RFC 9309 cases robots-parser does not follow', () => {
    // §2.2.3: a rule percent-encodes * and $ to match those characters in a URL.
    const SPECIAL = [
      'User-agent: *',
      'Disallow: /path/file-with-a-%2A.html',
      'Disallow: /path/foo-%24',
    ].join('\n');

    it('matches %2A and %24 in a rule against * and $ in the path', () => {
      expect(
        isAllowed(
          parseRobots(SPECIAL),
          'Googlebot',
          '/path/file-with-a-*.html',
        ),
      ).toEqual({
        allowed: false,
        group: '*',
        rule: '/path/file-with-a-%2A.html',
      });
      expect(allowed(SPECIAL, 'Googlebot', '/path/foo-$')).toBe(false);
      expect(allowed(SPECIAL, 'Googlebot', '/path/foo-%24')).toBe(false);
    });

    it('treats %2A in a rule as a plain character, not a wildcard', () => {
      expect(allowed(SPECIAL, 'Googlebot', '/path/file-with-a-b.html')).toBe(
        true,
      );
    });
  });
});

describe('contentSignalsFor', () => {
  const file = parseRobots(SIGNALS);

  it('falls back to the * group', () => {
    expect(contentSignalsFor(file, 'GPTBot')).toEqual({
      search: 'yes',
      'ai-input': 'yes',
      'ai-train': 'no',
    });
  });

  it("uses the agent's own group", () => {
    expect(contentSignalsFor(file, 'ccbot')).toEqual({
      'ai-train': 'No',
      search: 'yes',
    });
  });

  it('gives an agent whose own group declares none no signals', () => {
    expect(contentSignalsFor(file, 'Amazonbot')).toEqual({});
  });

  it('returns no signals without a file', () => {
    expect(contentSignalsFor(null, 'GPTBot')).toEqual({});
  });
});

describe('robotsFromFetch', () => {
  const ROBOTS_URL = `${ORIGIN}/robots.txt`;
  const textFetch = (body: string, init?: Partial<FetchOk>): FetchOk =>
    okFetch(ROBOTS_URL, body, {
      headers: { 'content-type': 'text/plain; charset=utf-8' },
      ...init,
    });
  const HTML =
    '<!DOCTYPE html>\n<html lang="en"><head><title>Shop</title></head><body><p>Hello</p></body></html>';

  it('parses a 200 text response', () => {
    expect(robotsFromFetch(textFetch(SHOP))).toEqual({
      state: 'ok',
      file: parseRobots(SHOP),
    });
  });

  it.each([404, 410, 403])('treats status %i as absent', (status) => {
    expect(robotsFromFetch(textFetch('Not found', { status }))).toEqual({
      state: 'absent',
      file: null,
    });
  });

  it('treats a redirect left unfollowed as absent', () => {
    expect(robotsFromFetch(textFetch('', { status: 301 }))).toEqual({
      state: 'absent',
      file: null,
    });
  });

  it('treats an HTML page served at /robots.txt as absent', () => {
    expect(robotsFromFetch(okFetch(ROBOTS_URL, HTML))).toEqual({
      state: 'absent',
      file: null,
    });
    expect(robotsFromFetch(textFetch(HTML))).toEqual({
      state: 'absent',
      file: null,
    });
  });

  it('parses a robots.txt body served as text/html', () => {
    expect(robotsFromFetch(okFetch(ROBOTS_URL, CLOSED))).toEqual({
      state: 'ok',
      file: parseRobots(CLOSED),
    });
  });

  // `Disallow: /private-area`, cut after `/priv` by the fetcher's size limit.
  const CUT = ['User-agent: *', 'Disallow: /admin', 'Disallow: /priv'];

  it.each([
    { name: 'LF', eol: '\n' },
    { name: 'CRLF', eol: '\r\n' },
    { name: 'CR', eol: '\r' },
  ])(
    'drops the last line of a truncated body ($name line endings)',
    ({ eol }) => {
      const { state, file } = robotsFromFetch(
        textFetch(CUT.join(eol), { truncated: true }),
      );
      expect(state).toBe('ok');
      expect(isAllowed(file, 'Googlebot', '/privacy').allowed).toBe(true);
      expect(isAllowed(file, 'Googlebot', '/admin').allowed).toBe(false);
    },
  );

  it('keeps the last line of a complete body', () => {
    const { file } = robotsFromFetch(textFetch(CUT.join('\n')));
    expect(isAllowed(file, 'Googlebot', '/privacy').allowed).toBe(false);
  });

  it('keeps every line of a truncated body that ends with a line break', () => {
    const { file } = robotsFromFetch(
      textFetch('User-agent: *\nDisallow: /private-area\n', {
        truncated: true,
      }),
    );
    expect(isAllowed(file, 'Googlebot', '/private-area').allowed).toBe(false);
  });

  it('reads a truncated body without a line break as an empty file', () => {
    // The whole body is one line, which the cut may have shortened.
    expect(
      robotsFromFetch(textFetch('User-agent: *', { truncated: true })),
    ).toEqual({ state: 'ok', file: { groups: [], sitemaps: [] } });
  });

  // 429 counts as a server error, as it does for major crawlers.
  it.each([500, 503, 429])('treats status %i as unreachable', (status) => {
    expect(robotsFromFetch(textFetch('Unavailable', { status }))).toEqual({
      state: 'unreachable',
      file: null,
    });
  });

  // A bot challenge stands between Botside and the file, whatever its status: robots.txt
  // could not be read, so it is not taken as missing (calibration, first run).
  it.each<[string, Partial<FetchOk>]>([
    [
      'a 403 Cloudflare challenge',
      { status: 403, headers: { 'cf-mitigated': 'challenge' } },
    ],
    [
      'a 200 Cloudflare challenge',
      { status: 200, headers: { 'cf-mitigated': 'challenge' } },
    ],
    [
      'a 429 Vercel challenge',
      { status: 429, headers: { 'x-vercel-mitigated': 'challenge' } },
    ],
  ])('treats %s as unreachable', (_, init) => {
    const page =
      '<!doctype html><html><head><title>Checking the connection</title></head><body></body></html>';
    expect(
      robotsFromFetch(
        okFetch(ROBOTS_URL, page, {
          ...init,
          headers: { 'content-type': 'text/html', ...init.headers },
        }),
      ),
    ).toEqual({ state: 'unreachable', file: null });
  });

  // Cloudflare injects its detection script into a site's own error pages, so on robots.txt
  // only a challenge header or title counts as a challenge (review, first calibration run).
  it('reads a 403 error page that carries an injected detection script as no robots.txt', () => {
    const page =
      "<!doctype html><html><head><title>403 Forbidden</title></head><body><h1>Forbidden</h1><script src='/cdn-cgi/challenge-platform/scripts/jsd/main.js'></script></body></html>";
    expect(
      robotsFromFetch(
        okFetch(ROBOTS_URL, page, {
          status: 403,
          headers: { 'content-type': 'text/html' },
        }),
      ),
    ).toEqual({ state: 'absent', file: null });
  });

  it('treats a 403 page titled as a Cloudflare challenge as unreachable', () => {
    const page =
      '<!doctype html><html><head><title>Just a moment...</title></head><body></body></html>';
    expect(
      robotsFromFetch(
        okFetch(ROBOTS_URL, page, {
          status: 403,
          headers: { 'content-type': 'text/html' },
        }),
      ),
    ).toEqual({ state: 'unreachable', file: null });
  });

  // A redirect chain that never resolves, or a body that cannot be read as text, leaves
  // no usable file; every other failure leaves the file unreachable. The record names
  // every code, so a new code does not compile until it is given a state here.
  const FAILURES: Record<FetchErrorCode, RobotsState> = {
    'invalid-url': 'unreachable',
    'blocked-url': 'unreachable',
    'self-scan': 'unreachable',
    dns: 'unreachable',
    'blocked-address': 'unreachable',
    timeout: 'unreachable',
    'too-many-redirects': 'absent',
    tls: 'unreachable',
    network: 'unreachable',
    'bad-content-type': 'absent',
    'budget-exceeded': 'unreachable',
    'robots-disallowed': 'unreachable',
  };

  it.each(Object.entries(FAILURES))(
    'treats a %s failure as %s',
    (code, state) => {
      expect(robotsFromFetch(failFetch(code as FetchErrorCode))).toEqual({
        state,
        file: null,
      });
    },
  );

  it('treats a missing fetch as unreachable', () => {
    expect(robotsFromFetch(null)).toEqual({ state: 'unreachable', file: null });
  });
});

/* differential test against robots-parser */

interface Triple {
  name: string;
  text: string;
  agent: string;
  path: string;
}

const DIFFERENTIAL: {
  name: string;
  text: string;
  probes: [string, string][];
}[] = [
  {
    name: 'shop',
    text: SHOP,
    probes: [
      ['Googlebot', '/policies/refund-policy'],
      ['Googlebot', '/policies/shipping'],
      ['Googlebot', '/policies/shipping-policy'],
      ['gptbot', '/'],
      ['GPTBot', '/products/x'],
      ['BotsideBot', '/products/x'],
    ],
  },
  {
    name: 'RFC 9309 §5.1',
    text: RFC_SIMPLE,
    probes: [
      ['foobot', '/'],
      ['foobot', '/example/page.html'],
      ['foobot', '/example/allowed.gif'],
      ['foobot', '/publications/x'],
      ['barbot', '/example/page.html'],
      ['bazbot', '/example/other.html'],
      ['quxbot', '/example/x'],
      ['quxbot', '/a.gif'],
      ['otherbot', '/images/a.gif'],
      ['otherbot', '/a.gif?size=2'],
      ['otherbot', '/example/x'],
      ['otherbot', '/publications/x'],
    ],
  },
  {
    name: 'RFC 9309 §5.2',
    text: RFC_LONGEST,
    probes: [
      ['foobot', '/example/page/disallowed.gif'],
      ['foobot', '/example/page/other.gif'],
    ],
  },
  {
    name: 'merged groups',
    text: MERGED,
    probes: [
      ['ExampleBot', '/foo'],
      ['examplebot', '/baz'],
      ['ExampleBot', '/qux'],
    ],
  },
  {
    name: 'specific group',
    text: SPECIFIC,
    probes: [
      ['Googlebot', '/'],
      ['GOOGLEBOT', '/search?q=x'],
      ['Googlebot-Image', '/'],
      ['BotsideBot', '/about'],
    ],
  },
  {
    name: 'no * group',
    text: IMAGE_ONLY,
    probes: [
      ['Googlebot', '/photo.jpg'],
      ['Googlebot-Image', '/photo.jpg'],
    ],
  },
  {
    name: 'split agents',
    text: SPLIT_AGENTS,
    probes: [
      ['a', '/x'],
      ['b', '/x'],
      ['c', '/x'],
    ],
  },
  {
    name: 'versioned agent',
    text: VERSIONED,
    probes: [
      ['Googlebot', '/private'],
      ['Googlebot', '/public'],
    ],
  },
  {
    name: 'rule before any group',
    text: EARLY_RULE,
    probes: [
      ['Googlebot', '/early'],
      ['Googlebot', '/late'],
    ],
  },
  {
    name: 'patterns',
    text: PATTERNS,
    probes: [
      ['Googlebot', '/data/feed.json'],
      ['Googlebot', '/data/feed.json?v=2'],
      ['Googlebot', '/data/feed.jso'],
      ['Googlebot', '/docs/print/guide.pdf'],
      ['Googlebot', '/docs/print/guide.pdf?x'],
      ['Googlebot', '/docs/guide.pdf'],
      ['Googlebot', '/tmp'],
      ['Googlebot', '/tmp/cache.tmp'],
      ['Googlebot', '/a/b.gif'],
      ['Googlebot', '/a/b.gif?x=1'],
      ['Googlebot', '/exact'],
      ['Googlebot', '/exact/'],
      ['Googlebot', '/price$list'],
      ['Googlebot', '/Private/x'],
      ['Googlebot', '/private/x'],
      ['Googlebot', '/products?sort=asc'],
      ['Googlebot', '/products'],
      ['Googlebot', '/dir/x'],
      ['Googlebot', '/directory'],
      ['Googlebot', '/tag/x'],
      ['Googlebot', '/tags'],
    ],
  },
  {
    name: 'empty disallow',
    text: EMPTY_DISALLOW,
    probes: [
      ['Googlebot', '/'],
      ['Googlebot', '/anything'],
    ],
  },
  {
    name: 'encoding',
    text: ENCODED,
    probes: [
      ['Googlebot', '/caf%C3%A9'],
      ['Googlebot', '/café'],
      ['Googlebot', '/men%C3%BC'],
      ['Googlebot', '/menü'],
      ['Googlebot', '/~user/notes'],
      ['Googlebot', '/%7euser/notes'],
      ['Googlebot', '/foo/bar/%62%61%7A'],
      ['Googlebot', '/cafe'],
      ['Googlebot', '/a%2fb'],
      ['Googlebot', '/a/b'],
    ],
  },
  {
    name: 'format',
    text: FORMATTED,
    probes: [
      ['Googlebot', '/cart'],
      ['Googlebot', '/checkout/step-1'],
      ['Googlebot', '/'],
    ],
  },
  {
    name: 'closed',
    text: CLOSED,
    probes: [
      ['Googlebot', '/'],
      ['Googlebot', '/robots.txt'],
    ],
  },
  {
    name: 'signal-only * group',
    text: SIGNAL_ONLY,
    probes: [
      ['BotsideBot', '/'],
      ['GPTBot', '/'],
    ],
  },
];

const TRIPLES: Triple[] = DIFFERENTIAL.flatMap(({ name, text, probes }) =>
  probes.map(([agent, path]) => ({
    name: `${name}: ${agent} ${path}`,
    text,
    agent,
    path,
  })),
);

/** robots-parser's verdict, which is `undefined` for a URL it cannot judge. */
function oracle({ text, agent, path }: Triple): boolean | undefined {
  return robotsParser(ORIGIN, text).isAllowed(ORIGIN + path, agent);
}

describe('isAllowed agrees with robots-parser', () => {
  it('on at least 40 cases with both verdicts', () => {
    expect(TRIPLES.length).toBeGreaterThanOrEqual(40);
    expect(new Set(TRIPLES.map(oracle))).toEqual(new Set([true, false]));
  });

  it.each(TRIPLES)('$name', (triple) => {
    const verdict = oracle(triple);
    // An undefined verdict would pass for "allowed" and hide a disagreement.
    expect(verdict).toBeTypeOf('boolean');
    expect(
      isAllowed(parseRobots(triple.text), triple.agent, triple.path).allowed,
    ).toBe(verdict);
  });
});
