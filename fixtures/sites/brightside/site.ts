import type { RouteHandler, RouteResponse, SiteDefinition } from '../../server';

// Serves a page as Markdown to requests that ask for it (`Accept: text/markdown`), the way
// an edge with Markdown for agents does, and as HTML to everyone else. Both live in public/,
// so the Markdown twin is also reachable at its own `.md` URL.
function negotiated(html: string, markdown: string): RouteHandler {
  return ({ headers }): RouteResponse =>
    /\btext\/markdown\b/i.test(headers.accept ?? '')
      ? {
          file: markdown,
          headers: {
            'content-type': 'text/markdown; charset=utf-8',
            vary: 'Accept',
          },
        }
      : { file: html, headers: { vary: 'Accept' } };
}

export const site: SiteDefinition = {
  routes: {
    '/products/speckled-mug': negotiated(
      'public/products/speckled-mug/index.html',
      'public/products/speckled-mug.md',
    ),
  },
};
