import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: 'node',
    include: [
      'lib/**/*.test.ts',
      'fixtures/**/*.test.ts',
      'test/helpers/**/*.test.ts',
    ],
    passWithNoTests: true,
    // Every test file keeps its own fresh worker (`isolate` stays at its default, true), so
    // process-wide changes such as the DNS tests' resolver servers cannot leak into other
    // files. This only turns off Vitest's end-of-run hint that `isolate: false` is faster.
    experimental: { diagnostics: { isolate: false } },
  },
});
