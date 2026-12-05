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
  },
});
