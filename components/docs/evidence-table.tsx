import type { ReactElement } from 'react';
import { Stamp } from '@/components/ui/stamp';
import { EVIDENCE_MEANINGS } from '@/lib/report/labels';
import type { EvidenceLevel } from '@/lib/types';

const LEVELS: readonly EvidenceLevel[] = [
  'required',
  'strong',
  'emerging',
  'unproven',
];

/** The four evidence levels: the stamp, what it means and what it does to the score. */
export function EvidenceTable(): ReactElement {
  return (
    <table
      data-ui="evidence-table"
      className="w-full border-collapse text-left text-[0.9375rem] leading-normal"
    >
      <thead>
        <tr className="label-mono border-b-[1.5px] border-ink text-ink-2">
          <th scope="col" className="py-2 pr-4 font-medium">
            Level
          </th>
          <th scope="col" className="py-2 pr-4 font-medium">
            Meaning
          </th>
          <th scope="col" className="py-2 font-medium">
            Score effect
          </th>
        </tr>
      </thead>
      <tbody>
        {LEVELS.map((level) => (
          <tr key={level} className="border-b border-rule align-top">
            <th scope="row" className="py-3 pr-4 font-normal">
              <Stamp level={level} />
            </th>
            <td className="py-3 pr-4">{EVIDENCE_MEANINGS[level].meaning}</td>
            <td className="py-3">{EVIDENCE_MEANINGS[level].scoreEffect}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
