import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { HOSTILE_MARKERS } from '../helpers/fix-context';
import { APP_LOG } from './app-log';

// The log of the app server, read after every other spec of a full run (a run is alphabetical,
// and this file's name sorts last). It scans nothing and sends no request. Review Focus 3 and
// rule H3: a line Botside writes holds an event name, ids from closed lists and an error's
// scrubbed name and message, never an address, never page text and never a control character.

// Next.js's start banner names the addresses the server listens on; those lines are its own.
const BANNER = /^\s*- (Local|Network):/;
// The documentation ranges the end-to-end clients and the fixture sites' addresses come from.
const TEST_ADDRESS = /198\.51\.100\.|203\.0\.113\.|192\.0\.2\./;
// The control characters no line may hold (a tab, a line feed and a carriage return may).
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
// Next.js colours its own lines with SGR sequences even into a pipe; those are removed before
// a line of Next.js's is looked at. A line of Botside's own is looked at as it was written.
const SGR = /\u001b\[[0-9;]*m/g;
// The one error Next.js may log in a healthy run: abuse.spec.ts sends TRACE, which Next.js
// cannot turn into a Request and answers with its own 500 (decision 9 of the Milestone 5
// plan). The line, then its stack frames, is allowed; any other error, warning or stack is not.
const TRACE_FAILURE = "⨯ TypeError: 'TRACE' HTTP method is unsupported.";
// A fresh checkout (CI) builds with no `.next/cache`, and `next build` says so: a notice about
// the build machine, not about the app. Allowed only as this exact line.
const NO_BUILD_CACHE =
  '⚠ No build cache found. Please configure build caching for faster rebuilds. Read more: https://nextjs.org/docs/messages/no-cache';
const STACK_FRAME = /^\s+at /;
const TROUBLE = /⨯|⚠|error|warn/i;
const ROUTE_FAILURE =
  /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) \/api\/\w+ failed: /;

/** Whether Botside's own code wrote `line`: a JSON object with an `event`, or a route failure. */
function isBotsideLine(line: string): boolean {
  if (ROUTE_FAILURE.test(line)) return true;
  try {
    const parsed: unknown = JSON.parse(line);
    return typeof parsed === 'object' && parsed !== null && 'event' in parsed;
  } catch {
    return false;
  }
}

/** The lines (SGR removed) that report an error, a warning or a stack other than TRACE's. */
function troubleLines(lines: readonly string[]): string[] {
  const found: string[] = [];
  let inTraceStack = false;
  for (const raw of lines) {
    const line = raw.replace(SGR, '');
    if (STACK_FRAME.test(line)) {
      if (!inTraceStack) found.push(line);
      continue;
    }
    inTraceStack = line === TRACE_FAILURE;
    if (!inTraceStack && line.trim() !== NO_BUILD_CACHE && TROUBLE.test(line))
      found.push(line);
  }
  return found;
}

// Run alone, this reads the log of a server that has only started, and passes: the proof is
// the full run, after every other spec has scanned, refused and failed what it does.
test('the log of a whole run holds no address and no page text', () => {
  // This spec is last only in a run of one worker, unsharded and not fully parallel: fail
  // loudly in any other, rather than read a log that other specs are still writing.
  const { config } = test.info();
  expect(config.workers).toBe(1);
  expect(config.shard).toBeNull();
  expect(config.fullyParallel).toBe(false);
  const lines = readFileSync(APP_LOG, 'utf8').split('\n');
  expect(lines.length).toBeGreaterThan(1);

  const addresses = lines.filter(
    (line) => !BANNER.test(line) && TEST_ADDRESS.test(line),
  );
  expect(addresses).toEqual([]);

  const pageText = lines.filter(
    (line) =>
      line.includes('Hostile Pantry') ||
      HOSTILE_MARKERS.some((marker) => line.includes(marker)),
  );
  expect(pageText).toEqual([]);

  const own = lines.filter(isBotsideLine);
  expect(own.filter((line) => CONTROL.test(line))).toEqual([]);
  expect(lines.filter((line) => CONTROL.test(line.replace(SGR, '')))).toEqual(
    [],
  );

  // Next.js reports no error and no warning, except the TRACE failure it cannot avoid.
  expect(troubleLines(lines)).toEqual([]);

  // A healthy run writes no line of Botside's own: one here is a product failure to explain.
  expect(own).toEqual([]);
});
