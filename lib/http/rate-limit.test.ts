import { describe, expect, it } from 'vitest';
import { memoryStore, type KeyValueStore } from '../cache/report-cache';
import { createConcurrencyGate, createRateLimiter } from './rate-limit';

const WINDOW_MS = 600_000;
const ALLOWED = { allowed: true, retryAfterSeconds: 0 };

describe('createRateLimiter', () => {
  it('refuses the 11th hit in a window until the window ends', async () => {
    let clock = 1_000_000; // the window runs from 600,000 to 1,200,000
    const limiter = createRateLimiter(memoryStore(), () => clock);

    for (let i = 0; i < 10; i++) {
      expect(await limiter.hit('ip:1', 10, WINDOW_MS)).toEqual(ALLOWED);
    }
    expect(await limiter.hit('ip:1', 10, WINDOW_MS)).toEqual({
      allowed: false,
      retryAfterSeconds: 200,
    });
    clock = 1_199_999;
    expect(await limiter.hit('ip:1', 10, WINDOW_MS)).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
    clock = 1_200_000;
    expect(await limiter.hit('ip:1', 10, WINDOW_MS)).toEqual(ALLOWED);
  });

  it('counts each key on its own', async () => {
    const limiter = createRateLimiter(memoryStore(), () => 0);
    for (let i = 0; i < 10; i++) await limiter.hit('ip:1', 10, WINDOW_MS);

    expect(await limiter.hit('ip:2', 10, WINDOW_MS)).toEqual(ALLOWED);
    expect((await limiter.hit('ip:1', 10, WINDOW_MS)).allowed).toBe(false);
  });

  it('stores each counter with a TTL of one window', async () => {
    const inner = memoryStore();
    const ttls: number[] = [];
    const store: KeyValueStore = {
      ...inner,
      set: (key, value, ttlSeconds) => {
        ttls.push(ttlSeconds);
        return inner.set(key, value, ttlSeconds);
      },
    };
    const limiter = createRateLimiter(store, () => 0);
    await limiter.hit('ip:1', 10, WINDOW_MS);
    await limiter.hit('host:a.example', 6, WINDOW_MS);

    expect(ttls).toEqual([600, 600]);
  });

  it('allows every hit when the store fails', async () => {
    const failingStore: KeyValueStore = {
      get: () => Promise.reject(new Error('get failed')),
      set: () => Promise.reject(new Error('set failed')),
      delete: () => Promise.reject(new Error('delete failed')),
    };
    const limiter = createRateLimiter(failingStore, () => 0);
    for (let i = 0; i < 20; i++) {
      expect(await limiter.hit('ip:1', 10, WINDOW_MS)).toEqual(ALLOWED);
    }
  });
});

describe('createConcurrencyGate', () => {
  it('admits up to its maximum, and one more after a release', () => {
    const gate = createConcurrencyGate(2);
    const first = gate.tryEnter();
    expect(first).toBeTypeOf('function');
    expect(gate.tryEnter()).toBeTypeOf('function');
    expect(gate.tryEnter()).toBeNull();

    first?.();
    expect(gate.tryEnter()).toBeTypeOf('function');
    expect(gate.tryEnter()).toBeNull();
  });

  it('frees one place however often a release is called', () => {
    const gate = createConcurrencyGate(2);
    const release = gate.tryEnter();
    gate.tryEnter();

    release?.();
    release?.();
    expect(gate.tryEnter()).toBeTypeOf('function');
    expect(gate.tryEnter()).toBeNull();
  });
});
