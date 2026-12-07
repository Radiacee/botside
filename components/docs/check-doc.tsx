import Link from 'next/link';
import type { ReactElement, ReactNode } from 'react';
import type { CheckPageData } from '@/app/_data/checks';
import { Disclosure } from '@/components/ui/disclosure';
import { PageShell } from '@/components/ui/page-shell';
import { SnippetBlock } from '@/components/ui/snippet';
import { SourceList } from '@/components/ui/source-list';
import { Stamp } from '@/components/ui/stamp';
import { UrlForm } from '@/components/ui/url-form';
import { PAGES } from '@/lib/pages';

const GENERAL_VERSIONS =
  'The versions below are the general ones: a report fills in what it found on the site.';
const FIXES_OPENING = `A report offers these fixes when this check finds a problem. ${GENERAL_VERSIONS}`;
// An informational check finds no problem: a report lists its fixes as optional extras.
const OPTIONAL_OPENING = `A report lists these as optional extras when this check finds nothing in place. ${GENERAL_VERSIONS}`;

/**
 * The page of one check: what it tests, how it decides, what it cannot tell, its sources and
 * the general version of each fix it offers. A fix's `why` is not printed: some state a
 * finding, which is true in a report and false on a page without a scan (fact V22).
 */
export function CheckDocView(props: { data: CheckPageData }): ReactElement {
  const { data } = props;
  return (
    <PageShell
      title={data.title}
      width="report"
      lede={
        <div className="grid gap-3">
          <p className="label-mono text-ink-2">{data.group}</p>
          <Stamp level={data.evidence.level} scope={data.evidence.scope} />
          <p className="text-ink-2">{data.weightNote}</p>
        </div>
      }
    >
      <Section id="tests" title="What it tests">
        <p className="measure">{data.doc.tests}</p>
      </Section>
      <Section id="decides" title="How Botside decides">
        <p className="measure">{data.doc.decides}</p>
      </Section>
      <Section id="limits" title="What this cannot tell you">
        <p className="measure">{data.doc.limits}</p>
      </Section>
      <Section id="sources" title="Sources">
        {data.sources.length === 0 ? (
          <p className="measure">
            This check cites no outside source: it reports what the page&apos;s
            response shows.
          </p>
        ) : (
          <SourceList sources={data.sources} label={false} />
        )}
      </Section>
      <Section id="fixes" title="Fixes">
        {data.fixes.length === 0 ? (
          <p className="measure">
            Botside offers no fix for this check: it reports what it finds.
          </p>
        ) : (
          <div className="grid gap-10">
            <p className="measure">
              {data.optional ? OPTIONAL_OPENING : FIXES_OPENING}
            </p>
            {data.fixes.map((fix) => (
              <article key={fix.id} className="grid gap-4">
                <div>
                  <h3>{fix.title}</h3>
                  <p className="mt-1 text-ink-2">
                    {fix.effort} · {fix.role}
                  </p>
                </div>
                <div className="grid gap-3">
                  {fix.versions.map((version) => (
                    <Disclosure key={version.platform} summary={version.name}>
                      <SnippetBlock
                        snippet={version.snippet}
                        label={`${fix.title}, ${version.name}`}
                      />
                    </Disclosure>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </Section>
      <div className="mt-12 grid gap-8 border-t-[1.5px] border-ink pt-10">
        <p>
          <Link href={`${PAGES.methodology.path}#checks`}>All checks</Link>
        </p>
        <UrlForm label="Check your own page" />
      </div>
    </PageShell>
  );
}

function Section(props: {
  id: string;
  title: string;
  children: ReactNode;
}): ReactElement {
  const headingId = `${props.id}-title`;
  return (
    <section
      id={props.id}
      aria-labelledby={headingId}
      className="grid gap-4 border-t border-rule py-8 first-of-type:border-t-0"
    >
      <h2 id={headingId}>{props.title}</h2>
      {props.children}
    </section>
  );
}
