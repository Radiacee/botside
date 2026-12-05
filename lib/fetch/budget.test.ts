import { describe, expect, it, vi } from 'vitest';
import type { FetchResult, SafeFetch } from '../types';
import { withBudget } from './budget';

const EXCEEDED: FetchResult = { ok: false, code: 'budget-exceeded', ms: 0 };
const ANSWER: FetchResult = { ok: false, code: 'network', ms: 7 };

function countingFetch() {
  return vi.fn<SafeFetch>(async () => ANSWER);
}

describe('withBudget', () => {
  it('passes maxRequests calls through, then refuses without calling the inner fetch', async () => {
    const inner = countingFetch();
    const budget = withBudget(
      inner,
      { maxRequests: 2, totalBudgetMs: 25_000 },
      () => 0,
    );

    expect(await budget.fetch('https://a.example/')).toBe(ANSWER);
    expect(budget.exhausted()).toBe(false);
    await budget.fetch('https://a.example/x', { accept: 'text/plain' });
    expect(budget.exhausted()).toBe(true);

    expect(await budget.fetch('https://a.example/y')).toEqual(EXCEEDED);
    expect(inner).toHaveBeenCalledTimes(2);
    expect(inner).toHaveBeenLastCalledWith('https://a.example/x', {
      accept: 'text/plain',
    });
    expect(budget.count()).toBe(2);
  });

  it('counts a call when it starts, so parallel calls cannot overrun the limit', async () => {
    const inner = countingFetch();
    const budget = withBudget(
      inner,
      { maxRequests: 2, totalBudgetMs: 25_000 },
      () => 0,
    );

    const results = await Promise.all([
      budget.fetch('https://a.example/1'),
      budget.fetch('https://a.example/2'),
      budget.fetch('https://a.example/3'),
    ]);

    expect(results).toEqual([ANSWER, ANSWER, EXCEEDED]);
    expect(inner).toHaveBeenCalledTimes(2);
  });

  it('refuses once totalBudgetMs has passed since the first call', async () => {
    const inner = countingFetch();
    let clock = 1_000;
    const budget = withBudget(
      inner,
      { maxRequests: 10, totalBudgetMs: 500 },
      () => clock,
    );

    clock = 5_000; // time before the first call does not count
    expect(budget.exhausted()).toBe(false);
    await budget.fetch('https://a.example/');
    clock = 5_499;
    expect(budget.exhausted()).toBe(false);
    await budget.fetch('https://a.example/x');
    clock = 5_500;
    expect(budget.exhausted()).toBe(true);

    expect(await budget.fetch('https://a.example/y')).toEqual(EXCEEDED);
    expect(inner).toHaveBeenCalledTimes(2);
    expect(budget.count()).toBe(2);
  });
});
