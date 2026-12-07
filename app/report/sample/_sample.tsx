import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { samplePage } from '@/app/_data/samples';
import { Report } from '@/components/report/report';
import { PageShell } from '@/components/ui/page-shell';
import { UrlForm } from '@/components/ui/url-form';
import type { Platform } from '@/lib/ids';
import { SAMPLE_SLUGS, samplePath, type SampleSlug } from '@/lib/pages';
import { SAMPLES } from '@/lib/samples/registry';
import { pageMetadata } from '../../_lib/metadata';
import { SampleBanner } from './_banner';

/** The slug when it names a sample; else null. */
export function sampleSlugOf(value: string): SampleSlug | null {
  return (SAMPLE_SLUGS as readonly string[]).includes(value)
    ? (value as SampleSlug)
    : null;
}

/**
 * A sample's metadata. Every platform variant keeps the base path, so its canonical link
 * points at the sample on its detected platform.
 */
export function sampleMetadata(slug: SampleSlug): Metadata {
  const entry = SAMPLES[slug];
  return pageMetadata({
    title: `Sample report: ${entry.title}`,
    description: entry.blurb,
    path: samplePath(slug),
  });
}

/** A sample report on the fixes of `platform` (null: the detected platform's). */
export async function SampleReport(props: {
  slug: SampleSlug;
  platform: Platform | null;
}): Promise<ReactElement> {
  const { entry, view, catalog } = await samplePage(props.slug, props.platform);
  return (
    <PageShell title={`Sample report: ${entry.brand}`} width="report">
      <Report
        view={view}
        catalog={catalog}
        banner={<SampleBanner brand={entry.brand} host={view.host} />}
      />
      <div className="mt-10 print:hidden">
        <UrlForm
          label="Run this on your own page"
          submitLabel="Scan this page"
        />
      </div>
    </PageShell>
  );
}
