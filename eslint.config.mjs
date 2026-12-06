import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Spec §11: scanned content is only ever rendered as escaped text. The one exception is
    // components/ui/code-block.tsx, which renders only the HTML lib/highlight.ts makes from
    // Botside-generated code: the next object turns the rule off for that file alone, and
    // nothing else may turn it off.
    files: ['**/*.{js,jsx,mjs,ts,tsx,mts,cts}'],
    rules: { 'react/no-danger': 'error' },
  },
  {
    files: ['components/ui/code-block.tsx'],
    rules: { 'react/no-danger': 'off' },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
  ]),
]);

export default eslintConfig;
