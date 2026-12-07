import Link from 'next/link';
import type { ReactElement } from 'react';
import { Stamp } from '@/components/ui/stamp';
import { CHECKS } from '@/lib/audit/registry';
import { GROUPS } from '@/lib/ids';
import { checkPath } from '@/lib/pages';
import { GROUP_LABELS, weightNote } from '@/lib/report/labels';

/** The 18 checks by group: each title links to its page, with its stamp and weight note. */
export function CheckTable(): ReactElement {
  return (
    <div data-ui="check-table" className="grid gap-10">
      {GROUPS.map((group) => {
        const headingId = `checks-${group}`;
        return (
          <div key={group} data-group={group}>
            <h3 id={headingId} className="mb-3">
              {GROUP_LABELS[group]}
            </h3>
            <table
              aria-labelledby={headingId}
              className="w-full border-collapse sm:table-fixed text-left text-[0.9375rem] leading-normal"
            >
              <thead>
                <tr className="label-mono border-b-[1.5px] border-ink text-ink-2">
                  <th scope="col" className="py-2 sm:w-[45%] pr-4 font-medium">
                    Check
                  </th>
                  <th scope="col" className="py-2 sm:w-[22%] pr-4 font-medium">
                    Evidence
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    Score
                  </th>
                </tr>
              </thead>
              <tbody>
                {CHECKS.filter((check) => check.group === group).map(
                  (check) => (
                    <tr
                      key={check.id}
                      className="border-b border-rule align-top"
                    >
                      <th scope="row" className="py-3 pr-4 font-semibold">
                        <Link href={checkPath(check.id)}>{check.title}</Link>
                      </th>
                      <td className="py-3 pr-4">
                        <Stamp level={check.evidence.level} />
                      </td>
                      <td className="py-3 text-ink-2">
                        {weightNote(check.group, check.weight)}
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
