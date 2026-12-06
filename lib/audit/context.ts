import type {
  FetchOk,
  PageFacts,
  PageSnapshot,
  Snapshot,
  StructuredData,
} from '../types';

/** A page that checks can read; `pageReadable()` narrows to it. */
export type ReadablePage = PageSnapshot & {
  result: FetchOk;
  facts: PageFacts;
  structured: StructuredData;
};

/**
 * Whether checks can read this page: a 2xx response, parsed facts and structured data (which
 * collection always reads together) and no bot challenge.
 */
export function pageReadable(p: PageSnapshot | null): p is ReadablePage {
  return (
    p !== null &&
    p.result.ok &&
    p.result.status >= 200 &&
    p.result.status < 300 &&
    p.facts !== null &&
    p.structured !== null &&
    !p.challenge.challenged
  );
}

/** The page that holds the product: the input page when it is one, else the sampled product page. */
export function productContext(s: Snapshot): PageSnapshot | null {
  return s.pageType === 'product' ? s.page : s.productPage;
}
