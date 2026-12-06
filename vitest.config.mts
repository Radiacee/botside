import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: 'node',
    include: [
      'app/**/*.test.ts',
      'app/**/*.test.tsx',
      'components/**/*.test.tsx',
      'lib/**/*.test.ts',
      'fixtures/**/*.test.ts',
      'test/*.test.ts',
      'test/helpers/**/*.test.ts',
    ],
    passWithNoTests: true,
    // Tests never contact real hosts: this file makes every DNS lookup find no address
    // unless a test injects its own (see the file).
    setupFiles: ['test/helpers/hermetic-dns.ts'],
    // Every test file keeps its own fresh worker (`isolate` stays at its default, true), so
    // process-wide changes such as the DNS tests' resolver servers cannot leak into other
    // files. This only turns off Vitest's end-of-run hint that `isolate: false` is faster.
    experimental: { diagnostics: { isolate: false } },
  },
});
