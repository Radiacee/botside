import { describe, expect, it, vi } from 'vitest';
import { parseRobots } from '@/lib/parse/robots';
import type { FetchResult, SafeFetch } from '@/lib/types';
import { okFetch } from '@/test/helpers/snapshot';
import {
  concurrencyLimit,
  deadlineAfter,
  disallowed,
  judgeableOrigins,
  neverThrowing,
  robotsGate,
  withinDeadline,
} from './gate';

const TIMED_OUT: FetchResult = { ok: false, code: 'timeout', ms: 25 };

describe('robotsGate', () => {
  it("judges a judgeable origin by BotsideBot's own group, and leaves any other URL to the fetch", () => {
    const file = parseRobots(
      'User-agent: *\nDisallow: /private/\n\nUser-agent: BotsideBot\nDisallow: /bots-only/\n',
    );
    const gate = robotsGate({ state: 'ok', file }, ['https://a.example']);

    expect(gate('https://a.example/bots-only/x')).toBe(false); // BotsideBot's own group decides
    expect(gate('https://a.example/private/x')).toBe(true); // and replaces the * group for it
    expect(gate('https://cdn.example/private/x')).toBe(true); // another origin is not this file's to judge
    expect(gate('not a url')).toBe(true); // left to the fetch, which refuses it
  });

  it('judges the query too', () => {
    const file = parseRobots('User-agent: *\nDisallow: /*?sort=\n');
    const gate = robotsGate({ state: 'ok', file }, ['https://a.example']);

    expect(gate('https://a.example/shop?sort=price')).toBe(false);
    expect(gate('https://a.example/shop')).toBe(true);
  });

  it('disallows a judgeable origin when robots.txt is unreachable, and allows it when there is none', () => {
    const unreachable = robotsGate({ state: 'unreachable', file: null }, [
      'https://a.example',
    ]);
    expect(unreachable('https://a.example/')).toBe(false);
    expect(unreachable('https://cdn.example/')).toBe(true);
    expect(
      robotsGate({ state: 'absent', file: null }, ['https://a.example'])(
        'https://a.example/x',
      ),
    ).toBe(true);
  });
});

describe('judgeableOrigins', () => {
  it('holds the input origin and the origin robots.txt was served from', () => {
    expect(
      judgeableOrigins(
        'https://a.example',
        okFetch('https://www.a.example/robots.txt', ''),
      ),
    ).toEqual(['https://a.example', 'https://www.a.example']);
  });
});

describe('disallowed', () => {
  it('is a robots-disallowed failure that names the URL, never sent unless a time is given', () => {
    expect(disallowed('https://a.example/x')).toEqual({
      ok: false,
      code: 'robots-disallowed',
      url: 'https://a.example/x',
      ms: 0,
    });
    expect(disallowed('https://a.example/x', 40)).toEqual({
      ok: false,
      code: 'robots-disallowed',
      url: 'https://a.example/x',
      ms: 40,
    });
  });
});

describe('neverThrowing', () => {
  it('passes the call and its result through', async () => {
    const answer = okFetch('https://a.example/', 'hello');
    const inner = vi.fn<SafeFetch>(async () => answer);

    const result = await neverThrowing(inner)('https://a.example/', {
      accept: 'text/plain',
    });

    expect(result).toBe(answer);
    expect(inner).toHaveBeenCalledWith('https://a.example/', {
      accept: 'text/plain',
    });
  });

  it('turns a fetch that throws, and one that rejects, into a network failure', async () => {
    const throwing: SafeFetch = () => {
      throw new Error('broken');
    };
    const rejecting: SafeFetch = () => Promise.reject(new Error('broken'));
    const network = { ok: false, code: 'network', ms: expect.any(Number) };

    expect(await neverThrowing(throwing)('https://a.example/')).toEqual(
      network,
    );
    expect(await neverThrowing(rejecting)('https://a.example/')).toEqual(
      network,
    );
  });
});

describe('withinDeadline', () => {
  it('gives every call the deadline as its signal and keeps its other options', async () => {
    const deadline = new AbortController().signal;
    const inner = vi.fn<SafeFetch>(async (url) => okFetch(url, ''));

    await withinDeadline(inner, deadline)('https://a.example/', {
      maxBytes: 10,
      signal: new AbortController().signal,
    });

    expect(inner).toHaveBeenCalledWith('https://a.example/', {
      maxBytes: 10,
      signal: deadline,
    });
  });

  it('turns a timeout into budget-exceeded once the deadline has aborted', async () => {
    const fetch = withinDeadline(async () => TIMED_OUT, AbortSignal.abort());

    expect(await fetch('https://a.example/')).toEqual({
      ...TIMED_OUT,
      code: 'budget-exceeded',
    });
  });

  it('leaves a timeout before the deadline, and every other result, as it is', async () => {
    const pending = new AbortController().signal;
    const aborted = AbortSignal.abort();
    const network: FetchResult = { ok: false, code: 'network', ms: 3 };
    const answer = okFetch('https://a.example/', '');

    expect(await withinDeadline(async () => TIMED_OUT, pending)('u')).toBe(
      TIMED_OUT,
    );
    expect(await withinDeadline(async () => network, aborted)('u')).toBe(
      network,
    );
    expect(await withinDeadline(async () => answer, aborted)('u')).toBe(answer);
  });
});

describe('deadlineAfter', () => {
  it('aborts at once for a negative budget', async () => {
    const deadline = deadlineAfter(-1);

    await vi.waitFor(() => expect(deadline.aborted).toBe(true));
  });

  it('takes the budgets AbortSignal.timeout refuses: fractional, endless or too long for a timer', () => {
    for (const ms of [1.5, Infinity, Number.NaN, 2 ** 40]) {
      expect(deadlineAfter(ms).aborted, String(ms)).toBe(false);
    }
  });
});

describe('concurrencyLimit', () => {
  /** A promise and the function that resolves it. */
  function gate() {
    let open = () => {};
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    return { opened, open };
  }
  /** Lets every task that can start, start. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('runs at most two tasks at once and starts the waiting ones in the order they came', async () => {
    const inSlot = concurrencyLimit(2);
    const gates = Array.from({ length: 5 }, gate);
    const started: number[] = [];
    let running = 0;
    let most = 0;
    const results = gates.map(({ opened }, index) =>
      inSlot(async () => {
        started.push(index);
        running++;
        most = Math.max(most, running);
        await opened;
        running--;
        return index;
      }),
    );

    await settle();
    expect(started).toEqual([0, 1]);
    gates[1].open(); // a later task finishing first hands its slot to the first that waits
    await settle();
    expect(started).toEqual([0, 1, 2]);
    gates[0].open();
    await settle();
    expect(started).toEqual([0, 1, 2, 3]);
    for (const { open } of gates) open();

    expect(await Promise.all(results)).toEqual([0, 1, 2, 3, 4]);
    expect(most).toBe(2);
  });

  it('hands on the slot of a task that fails, whose caller gets the failure', async () => {
    const inSlot = concurrencyLimit(1);

    const failing = inSlot(() => Promise.reject(new Error('broken')));
    const next = inSlot(async () => 'next');

    await expect(failing).rejects.toThrow('broken');
    expect(await next).toBe('next');
  });
});
