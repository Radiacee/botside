import tsconfigPaths from 'vite-tsconfig-paths';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [tsconfigPaths()],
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
