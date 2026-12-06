import { load } from 'cheerio';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { HOSTILE } from './fix-context';
import { inertProblems, renderHtml } from './render';

/** The problems of a piece of markup. */
function problemsOf(html: string): string[] {
  return inertProblems(load(html, null, false));
}

describe('renderHtml', () => {
  it('renders a hostile string as inert text', () => {
    const $ = renderHtml(createElement('p', null, HOSTILE));
    expect(inertProblems($)).toEqual([]);
    expect($.text()).toBe(HOSTILE);
    expect($('p')).toHaveLength(1);
    expect($('script')).toHaveLength(0);
  });

  it('loads the markup as a fragment, without html, head or body', () => {
    const $ = renderHtml(createElement('span', { className: 'x' }, 'a'));
    expect($.html()).toBe('<span class="x">a</span>');
  });
});

describe('inertProblems', () => {
  it('finds nothing in plain markup', () => {
    expect(
      problemsOf(
        '<section><h2 id="a">A</h2><a href="https://a.example/">x</a><form action="/report" method="get"><input name="url"></form></section>',
      ),
    ).toEqual([]);
  });

  it.each([
    'script',
    'iframe',
    'object',
    'embed',
    'img',
    'picture',
    'video',
    'audio',
    'link',
    'base',
    'meta',
    'style',
  ])('reports a %s element', (tag) => {
    const problems = problemsOf(`<div><${tag}></${tag}></div>`);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(`<${tag}>`);
  });

  it('reports an event handler attribute', () => {
    const problems = problemsOf('<button onclick="x()">b</button>');
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('onclick');
  });

  it.each([
    ['href', 'javascript:alert(1)'],
    ['src', ' JavaScript:alert(1)'],
    ['action', 'data:text/html,x'],
    ['formaction', 'VBScript:x'],
    ['srcdoc', 'data:text/html,<b>x</b>'],
  ])('reports a %s that can run code', (attribute, value) => {
    const problems = problemsOf(`<div ${attribute}="${value}"></div>`);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(attribute);
  });

  it('reports a style attribute outside a code block, and allows one inside', () => {
    const outside = problemsOf('<p style="color:red">x</p>');
    expect(outside).toHaveLength(1);
    expect(outside[0]).toContain('style');
    expect(
      problemsOf(
        '<div data-ui="code-block"><pre class="shiki botside" style="color:var(--shiki-foreground)"><code><span style="color:var(--shiki-token-keyword)">x</span></code></pre></div>',
      ),
    ).toEqual([]);
  });
});
