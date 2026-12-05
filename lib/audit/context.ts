import type { PageSnapshot, Snapshot } from '../types';

/** Whether checks can read this page: a 2xx response, parsed facts and no bot challenge. */
export function pageReadable(p: PageSnapshot | null): boolean {
  return (
    p !== null &&
    p.result.ok &&
    p.result.status >= 200 &&
    p.result.status < 300 &&
    p.facts !== null &&
    !p.challenge.challenged
  );
}

/** The page that holds the product: the input page when it is one, else the sampled product page. */
export function productContext(s: Snapshot): PageSnapshot | null {
  return s.pageType === 'product' ? s.page : s.productPage;
}
