import type { ReactElement } from 'react';
import type { ScoreView } from '@/lib/report/view-types';

/**
 * The headline score for Reach and Read, or why there is none. The number is set in ink:
 * a score is not a status, so it is never green, amber or red.
 */
export function ScorePanel(props: { score: ScoreView }): ReactElement {
  const { score } = props;
  const count = `${score.assessed} of ${score.total} checks assessed`;
  return (
    <div
      data-ui="score"
      data-assessable={score.assessable ? 'true' : 'false'}
      className="grid gap-3"
    >
      {score.assessable ? (
        <>
          <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span
              data-part="number"
              className="text-[clamp(4rem,12vw,6.5rem)] leading-none font-extrabold tracking-[-0.04em] text-ink tabular-nums"
            >
              {score.score}
            </span>
            <span className="text-ink-2">out of 100 for Reach and Read</span>
          </p>
          <ul
            data-part="parts"
            className="label-mono flex flex-wrap gap-x-6 gap-y-1 border-y border-rule py-2"
          >
            <li>Reach {part(score.reach)}</li>
            <li>Read {part(score.read)}</li>
          </ul>
          {score.capNote === null ? null : (
            <p
              data-part="cap"
              className="measure border-l-[1.5px] border-ink pl-3"
            >
              {score.capNote}
            </p>
          )}
        </>
      ) : (
        <>
          <p
            data-part="verdict"
            className="text-[clamp(2rem,6vw,3rem)] leading-none font-extrabold tracking-[-0.03em] text-ink"
          >
            Not assessable
          </p>
          <p data-part="reason" className="measure">
            {score.reason}
          </p>
        </>
      )}
      <p data-part="count" className="label-mono text-ink-2">
        {count}
      </p>
    </div>
  );
}

function part(value: number | null): string {
  return value === null ? 'not assessed' : String(value);
}
