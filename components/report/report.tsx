import type { ReactElement, ReactNode } from 'react';
import type { CatalogView, ReportView } from '@/lib/report/view-types';
import { BotViewPanel } from './bot-view';
import { CatalogSection } from './catalog-section';
import { CheckRoll } from './check-roll';
import { FetchLog } from './fetch-log';
import { FixList } from './fix-list';
import { FooterCta } from './footer-cta';
import { GooglePanel } from './google-panel';
import { HandledList } from './handled-list';
import { OptionalList } from './optional-list';
import { ReportActions } from './report-actions';
import { ReportHeader } from './report-header';
import { ReportSection } from './section';
import { ScorePanel } from './score-panel';

/**
 * A whole report, top to bottom (spec §5.2). The page owns the h1; every section here has an
 * h2, and a section with nothing in it is left out, except the score, the bot view and the
 * fix list.
 */
export function Report(props: {
  view: ReportView;
  catalog: CatalogView;
  banner?: ReactNode;
}): ReactElement {
  const { view, catalog } = props;
  const rolls = [
    { id: 'passed', title: 'Passed', kind: 'passed', checks: view.passed },
    {
      id: 'not-assessed',
      title: 'Could not be assessed',
      kind: 'not-assessed',
      checks: view.notAssessed,
    },
    {
      id: 'not-applicable',
      title: 'Not applicable',
      kind: 'not-applicable',
      checks: view.notApplicable,
    },
  ] as const;
  return (
    <article data-ui="report" className="grid">
      {props.banner}
      <ReportHeader view={view} />
      <ReportActions view={view} />
      <ReportSection id="score" title="Score">
        <ScorePanel score={view.score} />
      </ReportSection>
      <ReportSection id="bot-view" title="What the bot received">
        <BotViewPanel view={view} />
      </ReportSection>
      <ReportSection id="fix-list" title="Fix list">
        <FixList checks={view.fixList} />
      </ReportSection>
      {view.google.length === 0 ? null : (
        <ReportSection
          id="google"
          title="Google merchant-listing eligibility"
          variant="strip"
        >
          <GooglePanel view={view} />
        </ReportSection>
      )}
      {view.handled.length === 0 ? null : (
        <ReportSection id="handled" title="Handled for you">
          <HandledList checks={view.handled} />
        </ReportSection>
      )}
      {view.optional.length === 0 ? null : (
        <ReportSection id="optional" title="Optional and unproven">
          <OptionalList checks={view.optional} />
        </ReportSection>
      )}
      {rolls.every((roll) => roll.checks.length === 0) ? null : (
        <div data-part="rolls" className="mt-12 border-t-[1.5px] border-ink">
          {rolls.map((roll) =>
            roll.checks.length === 0 ? null : (
              <ReportSection
                key={roll.id}
                id={roll.id}
                title={roll.title}
                variant="roll"
              >
                <CheckRoll kind={roll.kind} checks={roll.checks} />
              </ReportSection>
            ),
          )}
        </div>
      )}
      {catalog.kind === 'none' ? null : (
        <ReportSection
          id="product-data"
          title="Product data sample"
          variant="strip"
        >
          <CatalogSection catalog={catalog} />
        </ReportSection>
      )}
      {view.fetches.length === 0 ? null : (
        <ReportSection id="fetch-log" title="What Botside fetched">
          <FetchLog rows={view.fetches} />
        </ReportSection>
      )}
      <FooterCta hire={view.hire} />
    </article>
  );
}
