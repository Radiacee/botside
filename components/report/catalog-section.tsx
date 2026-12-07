import type { ReactElement, ReactNode } from 'react';
import { SubmitButton } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { POLICY } from '@/lib/data/policy-facts';
import type { Platform } from '@/lib/ids';
import { FIELD_STATE_LABELS } from '@/lib/report/labels';
import type {
  CatalogRowView,
  CatalogSortKey,
  CatalogView,
} from '@/lib/report/view-types';
import type { FieldState } from '@/lib/types';

type SampleView = Extract<CatalogView, { kind: 'sample' }>;

const CATALOG_ACTION = '/api/catalog';

const FIELD_CLASSES: Readonly<Record<FieldState, string>> = {
  present: 'text-ink-2',
  missing: 'font-bold text-fail-ink',
  unknown: 'text-ink-3',
};

/** The Shopify product data sample: the offer, the table of a sample, or why there is none. */
export function CatalogSection(props: {
  catalog: CatalogView;
}): ReactElement | null {
  const { catalog } = props;
  if (catalog.kind === 'none') return null;
  return (
    <div data-ui="catalog" data-state={catalog.kind} className="grid gap-4">
      {catalog.kind === 'offer' ? (
        <Offer url={catalog.url} platform={catalog.platform} />
      ) : catalog.kind === 'refused' ? (
        <>
          <Notice>{catalog.message}</Notice>
          <Offer url={catalog.url} platform={catalog.platform} />
        </>
      ) : catalog.kind === 'unavailable' ? (
        <p className="measure">{catalog.summary}</p>
      ) : (
        <Sample catalog={catalog} />
      )}
    </div>
  );
}

function Offer(props: {
  url: string;
  platform: Platform | null;
}): ReactElement {
  return (
    <>
      <p className="measure">
        Shopify stores publish product data at /products.json. Botside can read
        up to {POLICY.catalogProducts} products and list the gaps: thin
        descriptions, single images, missing SKUs, vendors and product types,
        and barcodes for the first {POLICY.catalogDetails}.
      </p>
      <form method="post" action={CATALOG_ACTION}>
        <input type="hidden" name="url" value={props.url} />
        {props.platform === null ? null : (
          <input type="hidden" name="platform" value={props.platform} />
        )}
        <SubmitButton variant="secondary">
          Sample this store&apos;s product data
        </SubmitButton>
      </form>
      <p className="text-sm text-ink-2">
        Uses up to {POLICY.catalogRequests} fetches, each following at most{' '}
        {POLICY.maxRedirects} redirects, and counts as one scan.
      </p>
    </>
  );
}

function Sample(props: { catalog: SampleView }): ReactElement {
  const { catalog } = props;
  return (
    <>
      <p className="measure">{catalog.summary}</p>
      <p className="label-mono text-ink-2">Read {catalog.sampledAt}.</p>
      {catalog.atLimit ? (
        <p className="measure text-ink-2">
          The store lists at least {POLICY.catalogProducts} products; these are
          the first.
        </p>
      ) : null}
      <div
        role="region"
        aria-label="Product data table"
        tabIndex={0}
        className="overflow-x-auto border-y-[1.5px] border-ink bg-paper"
      >
        <table className="w-full min-w-[48rem] border-collapse text-left text-sm">
          <caption className="sr-only">
            The products Botside read, with the gaps found in each
          </caption>
          <thead className="bg-paper-2">
            <tr>
              <Header sort={catalog.sort} sortKey="title">
                Product
              </Header>
              <Header sort={catalog.sort} sortKey="words">
                Description words
              </Header>
              <Header sort={catalog.sort} sortKey="images">
                Images
              </Header>
              <Header sort={catalog.sort}>SKU</Header>
              <Header sort={catalog.sort}>Vendor</Header>
              <Header sort={catalog.sort}>Type</Header>
              <Header sort={catalog.sort}>Barcode</Header>
              <Header sort={catalog.sort} sortKey="gaps">
                Gaps
              </Header>
            </tr>
          </thead>
          <tbody>
            {catalog.rows.map((row, index) => (
              <Row key={index} row={row} />
            ))}
          </tbody>
        </table>
      </div>
      {catalog.csvHref === null ? null : (
        <p>
          <a href={catalog.csvHref}>Download CSV</a>
        </p>
      )}
    </>
  );
}

// A column header; a sortable one is a plain link to the same report sorted by it.
function Header(props: {
  sort: SampleView['sort'];
  sortKey?: CatalogSortKey;
  children: ReactNode;
}): ReactElement {
  const { sort, sortKey } = props;
  const active = sort !== null && sortKey !== undefined && sort.key === sortKey;
  return (
    <th
      scope="col"
      aria-sort={
        active ? (sortKey === 'gaps' ? 'descending' : 'ascending') : undefined
      }
      className="label-mono border-b border-rule px-3 py-2 align-bottom font-medium whitespace-nowrap text-ink-2"
    >
      {sort !== null && sortKey !== undefined ? (
        <a href={sort.hrefs[sortKey]}>{props.children}</a>
      ) : (
        props.children
      )}
    </th>
  );
}

function Row(props: { row: CatalogRowView }): ReactElement {
  const { row } = props;
  const cell = 'border-b border-rule px-3 py-2 align-top';
  return (
    <tr>
      <td className={`${cell} min-w-[10rem]`}>
        {row.href === null ? (
          <span className="font-bold">{row.title}</span>
        ) : (
          <a href={row.href} rel="nofollow noopener" className="font-bold">
            {row.title}
          </a>
        )}
        <span className="block font-mono text-xs text-ink-3 [overflow-wrap:anywhere]">
          {row.handle}
        </span>
      </td>
      <td className={`${cell} tabular-nums`}>{row.words}</td>
      <td className={`${cell} tabular-nums`}>{row.images}</td>
      <Field state={row.sku} />
      <Field state={row.vendor} />
      <Field state={row.productType} />
      <Field state={row.barcode} />
      <td className={`${cell} min-w-[8rem]`}>
        <ul className="flex flex-wrap gap-1">
          {row.gaps.map((gap) => (
            <li
              key={gap.id}
              className="label-mono border border-fail-ink bg-fail-wash px-1 tracking-normal whitespace-normal text-fail-ink normal-case"
            >
              {gap.label}
            </li>
          ))}
          {row.unknown.map((gap) => (
            <li
              key={gap.id}
              className="label-mono border border-dashed border-rule-strong px-1 tracking-normal whitespace-normal text-ink-3 normal-case"
            >
              not checked: {gap.label}
            </li>
          ))}
        </ul>
      </td>
    </tr>
  );
}

function Field(props: { state: FieldState }): ReactElement {
  return (
    <td
      className={`border-b border-rule px-3 py-2 align-top ${FIELD_CLASSES[props.state]}`}
    >
      {FIELD_STATE_LABELS[props.state]}
    </td>
  );
}
