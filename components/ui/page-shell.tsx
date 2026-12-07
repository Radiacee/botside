import type { ReactElement, ReactNode } from 'react';

const WIDTHS = {
  text: 'max-w-[46rem]',
  report: 'max-w-[56rem]',
  wide: 'max-w-[72rem]',
} as const;

/** A page's main landmark: its one h1, an optional lede, then the page. */
export function PageShell(props: {
  title: string;
  lede?: ReactNode;
  width?: 'text' | 'report' | 'wide';
  children: ReactNode;
}): ReactElement {
  const width = props.width ?? 'wide';
  return (
    <main
      id="main"
      tabIndex={-1}
      data-ui="page"
      data-width={width}
      className="flex-1 px-5 pt-10 pb-20 outline-none md:px-8 md:pt-14 xl:px-12"
    >
      <div className={`mx-auto w-full ${WIDTHS[width]}`}>
        <header data-part="head">
          <h1>{props.title}</h1>
          {props.lede === undefined ? null : (
            <div data-part="lede">{props.lede}</div>
          )}
        </header>
        {props.children}
      </div>
    </main>
  );
}
