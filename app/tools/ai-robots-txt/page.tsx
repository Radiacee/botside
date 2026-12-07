import { connection } from 'next/server';
import { ToolLede } from '@/components/tools/tool-lede';
import {
  PlatformField,
  RadioField,
  TextField,
  ToolForm,
} from '@/components/tools/tool-form';
import { ToolOutput } from '@/components/tools/tool-output';
import { PageShell } from '@/components/ui/page-shell';
import { UrlForm } from '@/components/ui/url-form';
import { PLACEHOLDER_ORIGIN } from '@/lib/fixes/escape';
import { PAGES } from '@/lib/pages';
import type { RawParams } from '@/lib/report/params';
import {
  TOOL_CHECKS,
  readRobotsTool,
  robotsToolContext,
  robotsToolSiteRefused,
  toolResult,
} from '@/lib/tools/params';
import { pageMetadata } from '../../_lib/metadata';

export const instant = false;

export const metadata = pageMetadata(PAGES.toolRobots);

const TRAINING_OPTIONS = [
  { value: 'allow', label: 'Leave them alone' },
  { value: 'block', label: 'Opt out of AI training' },
] as const;

const PLACEHOLDER_HOST = new URL(PLACEHOLDER_ORIGIN).host;

export default async function RobotsToolPage(props: {
  searchParams: Promise<RawParams>;
}) {
  const input = readRobotsTool(await props.searchParams);
  await connection(); // nothing below runs in a prerender or a prefetch (U4, U5)
  const result = await toolResult('robots-ai-rules', robotsToolContext(input));
  return (
    <PageShell
      title={PAGES.toolRobots.title}
      width="report"
      lede={
        <ToolLede checkId={TOOL_CHECKS['robots-ai-rules']}>
          {PAGES.toolRobots.description}
        </ToolLede>
      }
    >
      <ToolForm action={PAGES.toolRobots.path} legend="Your robots.txt rules">
        <PlatformField value={input.platform} />
        <RadioField
          name="training"
          legend="AI training crawlers"
          value={input.training}
          options={TRAINING_OPTIONS}
        />
        <TextField
          name="site"
          label="Your site (optional): used in the Sitemap line and the Webflow steps"
          defaultValue={input.site}
          placeholder={PLACEHOLDER_HOST}
          note={
            robotsToolSiteRefused(input)
              ? `Botside cannot use this address, so the output uses ${PLACEHOLDER_HOST}.`
              : undefined
          }
        />
      </ToolForm>
      <ToolOutput result={result} />
      <div className="mt-16 border-t border-rule pt-8">
        <UrlForm label="Check a page with Botside" />
      </div>
    </PageShell>
  );
}
