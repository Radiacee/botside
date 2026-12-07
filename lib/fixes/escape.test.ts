import { load } from 'cheerio';
import { describe, expect, it } from 'vitest';
import { HOSTILE, HOSTILE_MARKERS } from '@/test/helpers/fix-context';
import {
  PLACEHOLDER,
  PLACEHOLDER_ORIGIN,
  fence,
  htmlAttr,
  htmlText,
  jsonLdScript,
  mdText,
  placeholder,
  safeJson,
  safeOrigin,
  safeUrl,
} from './escape';

// Every URL safeUrl lets through: a plain host, then only characters that are
// inert in Liquid, PHP and TypeScript strings, HTML attributes and Markdown.
const SAFE_URL =
  /^https?:\/\/[a-z0-9._-]+\/[A-Za-z0-9._~:\/?#\[\]@!$&'()*+,;=%-]*$/;

describe('safeOrigin', () => {
  it.each([
    'https://tidewater.example',
    'http://shop.example',
    'https://xn--bcher-kva.example',
    'https://my_shop.example',
  ])('keeps %s', (origin) => {
    expect(safeOrigin({ origin })).toBe(origin);
  });

  it.each([
    'https://{{7*7}}.example',
    'https://a"b.example',
    "https://a'b.example",
    'https://a`b.example',
    'https://a$b.example',
    'https://a;b.example',
    'https://a&b.example',
  ])('replaces the host characters of %s', (origin) => {
    expect(safeOrigin({ origin })).toBe(PLACEHOLDER_ORIGIN);
  });

  it.each([
    HOSTILE,
    '',
    'javascript:alert(1)',
    'https://a.example/path',
    'https://a.example:8443',
    'https://user@a.example',
    'ftp://a.example',
  ])('replaces %j, which is not a plain origin', (origin) => {
    expect(safeOrigin({ origin })).toBe(PLACEHOLDER_ORIGIN);
  });
});

describe('safeUrl', () => {
  it.each([
    ['https://a.example/sitemap.xml', 'https://a.example/sitemap.xml'],
    ['https://a.example/s.xml?x=1&y=2', 'https://a.example/s.xml?x=1&y=2'],
    ['https://a.example/a b.xml', 'https://a.example/a%20b.xml'],
    ['https://a.example/{{7*7}}.xml', 'https://a.example/%7B%7B7*7%7D%7D.xml'],
    [
      'https://a.example/s.xml?q={{7*7}}',
      'https://a.example/s.xml?q=%7B%7B7*7%7D%7D',
    ],
  ])('turns %s into %s', (url, expected) => {
    expect(safeUrl(url)).toBe(expected);
    expect(expected).toMatch(SAFE_URL);
  });

  it('percent-encodes backticks and vertical bars in the query', () => {
    const result = safeUrl('https://a.example/s.xml?q=`x`|y');

    expect(result).not.toBeNull();
    expect(result).not.toMatch(/[`|]/);
    expect(result).toMatch(SAFE_URL);
  });

  it('refuses relative, non-web, hostile, overlong and missing URLs', () => {
    const longUrl = 'https://a.example/'.padEnd(3_000, 'a');
    const refused = [
      '/sitemap.xml',
      'sitemap.xml',
      'ftp://a.example/s.xml',
      'javascript:alert(1)',
      HOSTILE,
      'https://{{7*7}}.example/s.xml',
      longUrl,
      null,
    ];

    expect(longUrl).toHaveLength(3_000);
    for (const url of refused) {
      expect(safeUrl(url), String(url).slice(0, 40)).toBeNull();
    }
  });
});

describe('safeJson and jsonLdScript', () => {
  it('write JSON that no script, template or HTML context can read as markup', () => {
    const nasty = {
      name: HOSTILE,
      'k<{': ['a\u2028b', '&', 1, null, true, { deep: '}}' }],
      emoji: '☕',
    };
    expect(JSON.parse(safeJson(nasty))).toEqual(nasty);
    expect(safeJson(nasty)).not.toMatch(/[<>&\u2028\u2029]|\{\{|\{%/);
    expect(safeJson('</script>')).toBe('"\\u003c/script\\u003e"');
    expect(safeJson({ a: { b: [1, 2] } })).toBe(
      JSON.stringify({ a: { b: [1, 2] } }, null, 2),
    ); // structure untouched
    expect(safeJson(undefined)).toBe('null');
    expect(jsonLdScript({ name: HOSTILE }).match(/<\/?script/g)).toHaveLength(
      2,
    );
  });

  it('write one line with an indent of 0', () => {
    const value = { a: '<b>{{ 7*7 }}' };
    const text = safeJson(value, 0);
    expect(text).not.toContain('\n');
    expect(text).not.toMatch(/[<>]|\{\{/);
    expect(JSON.parse(text)).toEqual(value);
  });

  it('wrap the JSON in one JSON-LD script element', () => {
    expect(jsonLdScript({ a: 1 })).toBe(
      '<script type="application/ld+json">\n{\n  "a": 1\n}\n</script>',
    );
  });
});

describe('htmlAttr, htmlText and mdText', () => {
  it('give back the original text when the HTML is parsed', () => {
    expect(
      load(`<meta content="${htmlAttr(HOSTILE)}">`)('meta').attr('content'),
    ).toBe(HOSTILE);
    expect(load(`<p>${htmlText(HOSTILE)}</p>`)('p').text()).toBe(HOSTILE);
  });

  it('leave no hostile marker in their output', () => {
    for (const text of [
      safeJson(HOSTILE),
      htmlAttr(HOSTILE),
      htmlText(HOSTILE),
      mdText(HOSTILE),
    ]) {
      for (const marker of HOSTILE_MARKERS) expect(text).not.toContain(marker);
    }
  });

  it('escape the HTML characters and the template braces', () => {
    expect(htmlAttr(`&<>"'{}`)).toBe('&amp;&lt;&gt;&quot;&#39;&#123;&#125;');
    expect(htmlText(`&<>"'{}`)).toBe('&amp;&lt;&gt;&quot;&#39;&#123;&#125;');
  });

  it('keep Markdown text on one line, with every special character inert', () => {
    expect(mdText('a\n# b')).toBe('a \\# b');
    expect(mdText('![x](http://t.example/p.png)')).toBe(
      '\\!\\[x\\]\\(http\\://t.example/p.png\\)',
    );
    expect(mdText('{{ 7*7 }} <b> & `x` | y_z')).toBe(
      '&#123;&#123; 7\\*7 &#125;&#125; &lt;b&gt; &amp; \\`x\\` \\| y\\_z',
    );
    expect(mdText(' \t a\r\n\x00\x7f\u2028\u2029b ~$\\ ')).toBe(
      'a b \\~\\$\\\\',
    );
  });

  it('escape what a GFM renderer would turn into a link', () => {
    expect(mdText('see https://a.example')).toBe('see https\\://a.example');
    expect(mdText('www.a.example or WWW.b.example')).toBe(
      'www\\.a.example or WWW\\.b.example',
    );
    expect(mdText('a@b.example')).toBe('a\\@b.example');
  });

  it.each([
    ['- item', '\\- item'],
    ['+ item', '\\+ item'],
    ['---', '\\---'],
    ['- - -', '\\- - -'],
    ['-', '\\-'],
    ['  - padded', '\\- padded'],
    ['1. item', '1\\. item'],
    ['12. x', '12\\. x'],
    ['1.', '1\\.'],
    ['1) item', '1\\) item'],
  ])('escapes the block start of %j', (text, escaped) => {
    expect(mdText(text)).toBe(escaped);
  });

  it.each(['3.5 kg', '2026-12-06', 'plain - text 1. two'])(
    'leaves %j as it is',
    (text) => {
      expect(mdText(text)).toBe(text);
    },
  );
});

describe('fence and placeholder', () => {
  it('fence code with more backticks than it holds', () => {
    expect(fence('a ``` b', 'txt')).toBe('````txt\na ``` b\n````');
    expect(fence('x\n', 'liquid')).toBe('```liquid\nx\n```');
  });

  it('name a value the reader must fill in', () => {
    expect(placeholder('product name')).toBe('REPLACE_WITH_PRODUCT_NAME');
    expect(placeholder('product name')).toMatch(PLACEHOLDER);
    expect(placeholder('GTIN-13 code')).toBe('REPLACE_WITH_GTIN_13_CODE');
  });
});
