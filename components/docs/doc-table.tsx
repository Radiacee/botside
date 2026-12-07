import type { ReactElement, ReactNode } from 'react';

/**
 * A table of a text page, on paper with rules: a visible caption, one column header per head
 * cell, and a region that scrolls sideways on a narrow screen and can be reached by keyboard.
 */
export function DocTable(props: {
  caption: string;
  head: readonly string[];
  rows: readonly (readonly ReactNode[])[];
}): ReactElement {
  return (
    <div
      data-ui="doc-table"
      role="region"
      aria-label={props.caption}
      tabIndex={0}
      className="overflow-x-auto"
    >
      <table className="w-full border-collapse text-left text-[0.9375rem] leading-normal">
        <caption className="label-mono pb-2 text-left text-ink-2">
          {props.caption}
        </caption>
        <thead>
          <tr className="label-mono border-b-[1.5px] border-ink text-ink-2">
            {props.head.map((cell, index) => (
              <th key={index} scope="col" className="py-2 pr-4 font-medium">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {props.rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-b border-rule align-top">
              {row.map((cell, index) => (
                <td
                  key={index}
                  className="py-3 pr-4 last:pr-0 [&_code]:whitespace-nowrap"
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
