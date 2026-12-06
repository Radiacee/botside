import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The repository root, from this file's own URL (so it does not depend on the working directory). */
export const REPO_ROOT: string = resolve(
  fileURLToPath(new URL('../..', import.meta.url)),
);

/** An absolute path inside the repository: `repoPath('fixtures', 'sites')`. */
export function repoPath(...parts: string[]): string {
  return resolve(REPO_ROOT, ...parts);
}
