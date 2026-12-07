import { STATUS_VALUES, THRESHOLDS, WEIGHT_VALUES } from '../config';
import type { CheckResult, ScoreResult, Status } from '../types';

const CONTENT_NOT_READ =
  "Botside could not read enough of this page's content, so a score would be misleading.";
const TOO_FEW_ASSESSED =
  'Botside could not complete enough of the checks, so a score would be misleading.';

/** Why a score is not assessable, as a code an agent or a prompt can carry instead of a sentence. */
export type NotAssessableCode = 'content-not-read' | 'too-few-checks' | 'other';

/** Why a score is not assessable, as a code: null for null; 'other' for a sentence this file does not write. */
export function notAssessableCode(
  reason: string | null,
): NotAssessableCode | null {
  if (reason === null) return null;
  if (reason === CONTENT_NOT_READ) return 'content-not-read';
  if (reason === TOO_FEW_ASSESSED) return 'too-few-checks';
  return 'other';
}

/** The statuses that carry a value: `pass`, `warn` and `fail`. */
type ValuedStatus = keyof typeof STATUS_VALUES;

function isValued(status: Status): status is ValuedStatus {
  return Object.hasOwn(STATUS_VALUES, status);
}

interface WeightSums {
  applicable: number; // every status but `na`
  assessed: number; // `pass`, `warn` and `fail`
  earned: number; // weight × status value
}

function sumWeights(results: readonly CheckResult[]): WeightSums {
  const sums: WeightSums = { applicable: 0, assessed: 0, earned: 0 };
  for (const { status, weight } of results) {
    if (status === 'na') continue;
    const w = WEIGHT_VALUES[weight];
    sums.applicable += w;
    if (isValued(status)) {
      sums.assessed += w;
      sums.earned += w * STATUS_VALUES[status];
    }
  }
  return sums;
}

/** `round(100 × Σ(w·v) / Σ(w))`, or `null` when no weight was assessed. */
function percent({ assessed, earned }: WeightSums): number | null {
  return assessed > 0 ? Math.round((100 * earned) / assessed) : null;
}

/**
 * The headline score over the Reach and Read checks, with a sub-score per group (spec §8).
 * A failed critical check caps the score at `THRESHOLDS.criticalCap`; `capped` says the cap
 * lowered it. There is no score when `read.raw-text` was not assessed, or when the assessed
 * weight is below `THRESHOLDS.coverageFloor` of the applicable weight. `total` and `assessed`
 * count checks in every group: those that apply (not `na`), and those that could be determined
 * (not `unknown` either).
 */
export function scoreChecks(results: readonly CheckResult[]): ScoreResult {
  const reach = results.filter((r) => r.group === 'reach');
  const read = results.filter((r) => r.group === 'read');
  const scored = [...reach, ...read];
  const sums = sumWeights(scored);
  const computed = percent(sums);
  const groups = {
    reach: percent(sumWeights(reach)),
    read: percent(sumWeights(read)),
  };
  const total = results.filter((r) => r.status !== 'na').length;
  const assessed = results.filter(
    (r) => r.status !== 'na' && r.status !== 'unknown',
  ).length;

  const notAssessable = (reason: string): ScoreResult => ({
    version: 1,
    assessable: false,
    score: null,
    capped: false,
    reason,
    groups,
    assessed,
    total,
  });
  const rawText = read.find((r) => r.id === 'read.raw-text');
  if (rawText === undefined || !isValued(rawText.status)) {
    return notAssessable(CONTENT_NOT_READ);
  }
  if (
    computed === null ||
    sums.assessed < THRESHOLDS.coverageFloor * sums.applicable
  ) {
    return notAssessable(TOO_FEW_ASSESSED);
  }

  const capped =
    computed > THRESHOLDS.criticalCap &&
    scored.some((r) => r.weight === 'critical' && r.status === 'fail');
  return {
    version: 1,
    assessable: true,
    score: capped ? THRESHOLDS.criticalCap : computed,
    capped,
    reason: null,
    groups,
    assessed,
    total,
  };
}
