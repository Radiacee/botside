import { describe, expect, it } from 'vitest';
import { memoryStore, type KeyValueStore } from '../cache/report-cache';
import { createConcurrencyGate, createRateLimiter } from './rate-limit';

const WINDOW_MS = 600_000;
const ALLOWED = { allowed: true, retryAfterSeconds: 0 };

interface StoreCall {
  method: 'get' | 'set' | 'delete';
  key: string;
  value?: unknown;
  ttlSeconds?: number;
}

/** A memory store that records every call made to it. */
function recordingStore(): { store: KeyValueStore; calls: StoreCall[] } {
  const inner = memoryStore();
  const calls: StoreCall[] = [];
  const store: KeyValueStore = {
    get: (key) => {
      calls.push({ method: 'get', key });
      return inner.get(key);
    },
    set: (key, value, ttlSeconds) => {
      calls.push({ method: 'set', key, value, ttlSeconds });
      return inner.set(key, value, ttlSeconds);
    },
    delete: (key) => {
      calls.push({ method: 'delete', key });
      return inner.delete(key);
    },
  };
  return { store, calls };
}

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
    const { store, calls } = recordingStore();
    const limiter = createRateLimiter(store, () => 0);
    await limiter.hit('ip:1', 10, WINDOW_MS);
    await limiter.hit('host:a.example', 6, WINDOW_MS);

    const writes = calls.filter((c) => c.method === 'set');
    expect(writes.map((c) => c.ttlSeconds)).toEqual([600, 600]);
  });

  it('keeps its key out of the store, under rl: and the SHA-256 hex of the key', async () => {
    const { store, calls } = recordingStore();
    const limiter = createRateLimiter(store, () => 1_000_000);
    await limiter.hit('ip:203.0.113.7', 10, WINDOW_MS);

    // sha256('ip:203.0.113.7'), then the window start
    const counterKey =
      'rl:68368b836af7b89c2c6ef9a3ada81a8da5851bac87288f23f98af357b8b6ba9f:600000';
    expect(calls).toEqual([
      { method: 'get', key: counterKey },
      { method: 'set', key: counterKey, value: 1, ttlSeconds: 600 },
    ]);
    expect(JSON.stringify(calls)).not.toContain('203.0.113.7');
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

  it('says when it is full, without taking a place', () => {
    const gate = createConcurrencyGate(2);
    expect(gate.isFull()).toBe(false);
    const first = gate.tryEnter();
    expect(gate.isFull()).toBe(false);
    gate.tryEnter();
    expect(gate.isFull()).toBe(true);
    expect(gate.isFull()).toBe(true);

    first?.();
    expect(gate.isFull()).toBe(false);
    expect(gate.tryEnter()).toBeTypeOf('function');
    expect(gate.isFull()).toBe(true);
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

describe('createConcurrencyGate, per key', () => {
  it('lets one key hold its share and no more, while others still enter', () => {
    const gate = createConcurrencyGate(4, 2);
    const first = gate.tryEnter('a');
    const second = gate.tryEnter('a');
    expect(first).toBeTypeOf('function');
    expect(second).toBeTypeOf('function');
    expect(gate.tryEnter('a')).toBeNull();
    expect(gate.isFull()).toBe(false);
    expect(gate.holds('a')).toBe(2);

    expect(gate.tryEnter('b')).toBeTypeOf('function');
    expect(gate.tryEnter()).toBeTypeOf('function');
  });

  it('gives a key its place back on release, once', () => {
    const gate = createConcurrencyGate(4, 2);
    const first = gate.tryEnter('a');
    const second = gate.tryEnter('a');

    first?.();
    expect(gate.holds('a')).toBe(1);
    const third = gate.tryEnter('a');
    expect(third).toBeTypeOf('function');

    third?.();
    third?.();
    expect(gate.holds('a')).toBe(1);
    expect(gate.tryEnter('b')).toBeTypeOf('function');
    expect(gate.tryEnter('c')).toBeTypeOf('function');
    expect(gate.tryEnter('d')).toBeTypeOf('function');
    expect(gate.isFull()).toBe(true);

    second?.();
    expect(gate.holds('a')).toBe(0);
    expect(gate.isFull()).toBe(false);
  });

  it('holds nothing for a key it does not know, or no longer holds', () => {
    const gate = createConcurrencyGate(4, 2);
    expect(gate.holds('a')).toBe(0);
    const release = gate.tryEnter('a');
    release?.();
    expect(gate.holds('a')).toBe(0);
  });

  it('refuses every key when it is full', () => {
    const gate = createConcurrencyGate(4, 2);
    for (const key of ['a', 'b', 'c', 'd']) {
      expect(gate.tryEnter(key)).toBeTypeOf('function');
    }
    expect(gate.tryEnter('e')).toBeNull();
    expect(gate.isFull()).toBe(true);
    expect(gate.holds('e')).toBe(0);
  });

  it('gives one key every place by default', () => {
    const gate = createConcurrencyGate(2);
    expect(gate.tryEnter('a')).toBeTypeOf('function');
    expect(gate.tryEnter('a')).toBeTypeOf('function');
    expect(gate.tryEnter('a')).toBeNull();
    expect(gate.holds('a')).toBe(2);
  });
});
