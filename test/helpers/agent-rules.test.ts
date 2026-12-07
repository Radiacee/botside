import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoPath } from './repo';
import { importsOf, sourceFiles } from './source-strings';

/*
 * The static guard of the Milestone 4 rules A1, A2, A4, A5 and A8: each rule reads the
 * non-test source of app/, components/ and lib/, and names the file and line of every break.
 * A file that does not exist yet adds nothing.
 */

const FILES = sourceFiles(['app', 'components', 'lib']);

/** `file:line: <what>` for every line of the files that holds the text, comments included. */
function textBreaks(
  files: readonly string[],
  text: string,
  what = `holds ${text}`,
): string[] {
  return files.flatMap((file) =>
    readFileSync(repoPath(file), 'utf8')
      .split('\n')
      .flatMap((line, index) =>
        line.includes(text) ? [`${file}:${index + 1}: ${what}`] : [],
      ),
  );
}

/**
 * What an import of `from` in `file` names: a repository path without its extension for
 * `@/…` and relative specifiers ('lib/server/runtime'), else the package specifier itself.
 */
function importTarget(file: string, from: string): string {
  if (from.startsWith('@/')) return withoutExtension(from.slice(2));
  if (from.startsWith('.')) {
    return withoutExtension(posix.join(posix.dirname(file), from));
  }
  return from;
}

function withoutExtension(path: string): string {
  return path.replace(/\.(ts|tsx|js|mjs)$/, '');
}

/** Whether the target is the module or anything under it. */
function within(target: string, module: string): boolean {
  return target === module || target.startsWith(`${module}/`);
}

/** `file:line: imports <from>` for every import of the files whose target `matches`. */
function importBreaks(
  files: readonly string[],
  matches: (target: string) => boolean,
): string[] {
  return files.flatMap((file) =>
    importsOf(file)
      .filter(({ from }) => matches(importTarget(file, from)))
      .map(({ from, line }) => `${file}:${line}: imports ${from}`),
  );
}

const except = (...allowed: string[]) =>
  FILES.filter((file) => !allowed.includes(file));

describe('the agent rules', () => {
  it('A1: one admission: audits, scans, slots and the engine are started where they always were', () => {
    const engine = [
      'lib/audit/run-audit.ts',
      'lib/server/runtime.ts',
      'lib/samples/build.ts',
      'lib/catalog/shopify.ts',
      'lib/server/catalog.ts',
    ];
    expect([
      ...textBreaks(except('lib/server/audit.ts'), '.audit('),
      ...textBreaks(except('lib/server/scan.ts'), '.start('),
      ...textBreaks(
        FILES.filter((file) => !file.startsWith('lib/server/')),
        'takeSlot(',
      ),
      ...['runAudit(', 'startAudit(', 'sampleCatalog('].flatMap((text) =>
        textBreaks(except(...engine), text),
      ),
    ]).toEqual([]);
  });

  it('A2: the tools cannot reach a report: lib/agents/ imports no cache, no fetch and, but for register.ts, no server code', () => {
    const agents = FILES.filter((file) => file.startsWith('lib/agents/'));
    expect([
      ...importBreaks(
        agents.filter((file) => file !== 'lib/agents/register.ts'),
        (target) => within(target, 'lib/server'),
      ),
      ...importBreaks(
        agents,
        (target) => within(target, 'lib/cache') || within(target, 'lib/fetch'),
      ),
    ]).toEqual([]);
  });

  it('A4: the summary sees structure only: lib/explain/ imports no server, cache or fetch code', () => {
    expect(
      importBreaks(
        FILES.filter((file) => file.startsWith('lib/explain/')),
        (target) =>
          within(target, 'lib/server') ||
          within(target, 'lib/cache') ||
          within(target, 'lib/fetch'),
      ),
    ).toEqual([]);
  });

  it('A5: only lib/explain/config.ts reads the summary variables', () => {
    const others = except('lib/explain/config.ts');
    expect([
      ...textBreaks(others, 'BOTSIDE_AI_SUMMARY'),
      ...textBreaks(others, 'BOTSIDE_AI_MODEL'),
    ]).toEqual([]);
  });

  it('A8: one door per package', () => {
    expect([
      ...importBreaks(
        except('lib/explain/explain.ts'),
        (target) => within(target, 'ai') && target !== 'ai/test',
      ),
      ...importBreaks(
        except('lib/server/explain.ts'),
        (target) => target === 'lib/explain/explain',
      ),
      ...importBreaks(except('app/api/mcp/route.ts'), (target) =>
        within(target, 'mcp-handler'),
      ),
      ...importBreaks(except('lib/agents/register.ts'), (target) =>
        within(target, '@modelcontextprotocol/server'),
      ),
      ...importBreaks(
        FILES,
        (target) =>
          within(target, 'ai/test') ||
          within(target, '@modelcontextprotocol/client'),
      ),
    ]).toEqual([]);
  });
});

describe('importTarget', () => {
  it('reads alias, relative and package specifiers', () => {
    expect(importTarget('lib/agents/spec.ts', '@/lib/server/runtime')).toBe(
      'lib/server/runtime',
    );
    expect(importTarget('lib/agents/spec.ts', '../server/runtime.ts')).toBe(
      'lib/server/runtime',
    );
    expect(importTarget('lib/explain/x.ts', './explain')).toBe(
      'lib/explain/explain',
    );
    expect(importTarget('lib/site.ts', 'ai')).toBe('ai');
    expect(within('ai/test', 'ai')).toBe(true);
    expect(within('aim', 'ai')).toBe(false);
  });
});
