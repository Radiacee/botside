import { connection } from 'next/server';
import { ToolLede } from '@/components/tools/tool-lede';
import { PlatformField, ToolForm } from '@/components/tools/tool-form';
import { ToolOutput } from '@/components/tools/tool-output';
import { Cite } from '@/components/ui/cite';
import { PageShell } from '@/components/ui/page-shell';
import { UrlForm } from '@/components/ui/url-form';
import { PAGES } from '@/lib/pages';
import type { RawParams } from '@/lib/report/params';
import {
  TOOL_CHECKS,
  productToolContext,
  readProductTool,
  toolResult,
} from '@/lib/tools/params';
import { pageMetadata } from '../../_lib/metadata';

export const instant = false;

export const metadata = pageMetadata(PAGES.toolProduct);

export default async function ProductToolPage(props: {
  searchParams: Promise<RawParams>;
}) {
  const input = readProductTool(await props.searchParams);
  await connection(); // nothing below runs in a prerender or a prefetch (U4, U5)
  const result = await toolResult('product-jsonld', productToolContext(input));
  return (
    <PageShell
      title={PAGES.toolProduct.title}
      width="report"
      lede={
        <ToolLede checkId={TOOL_CHECKS['product-jsonld']}>
          {PAGES.toolProduct.description}
        </ToolLede>
      }
    >
      <ToolForm action={PAGES.toolProduct.path} legend="Your product pages">
        <PlatformField value={input.platform} />
      </ToolForm>
      <ToolOutput result={result} />
      <div data-part="notes" className="mt-8 grid gap-3">
        {input.platform === 'wordpress' ? (
          <p className="measure">
            On WordPress, an SEO plugin such as Yoast SEO or Rank Math can
            replace WooCommerce&apos;s product data, and then this filter
            changes nothing: view the page source after adding it, and use the
            plugin&apos;s schema settings if the data is unchanged.
          </p>
        ) : null}
        <p className="measure">
          Fill in only what your pages say: structured data must match the
          visible page. <Cite ids={['google-ai-features']} />
        </p>
      </div>
      <div className="mt-16 border-t border-rule pt-8">
        <UrlForm label="Check a page with Botside" />
      </div>
    </PageShell>
  );
}
