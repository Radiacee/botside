import type { FetchResult, SafeFetch } from '../types';

export interface Budget {
  fetch: SafeFetch;
  count(): number;
  exhausted(): boolean;
}

const EXCEEDED: FetchResult = { ok: false, code: 'budget-exceeded', ms: 0 };

/**
 * Caps one audit's requests. A call counts when it starts. Once `maxRequests` calls were made,
 * or `totalBudgetMs` passed since the first call, further calls resolve `budget-exceeded`
 * without reaching `fetch`. A call already in flight is left to finish.
 */
export function withBudget(
  fetch: SafeFetch,
  limits: { maxRequests: number; totalBudgetMs: number },
  now: () => number = Date.now,
): Budget {
  let calls = 0;
  let firstCallAt: number | undefined;
  const exhausted = () =>
    calls >= limits.maxRequests ||
    (firstCallAt !== undefined && now() - firstCallAt >= limits.totalBudgetMs);

  return {
    fetch: (url, options) => {
      if (exhausted()) return Promise.resolve({ ...EXCEEDED });
      firstCallAt ??= now();
      calls += 1;
      return fetch(url, options);
    },
    count: () => calls,
    exhausted,
  };
}
