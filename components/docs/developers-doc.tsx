import Link from 'next/link';
import type { ReactElement, ReactNode } from 'react';
import type { DevelopersData } from '@/app/_data/developers';
import { CodeBlock } from '@/components/ui/code-block';
import { Disclosure } from '@/components/ui/disclosure';
import { PageShell } from '@/components/ui/page-shell';
import { TOOL_NAMES, TOOLS } from '@/lib/agents/spec';
import {
  API_ERRORS,
  REPORT_FIELDS,
  TOOL_RETURNS,
} from '@/lib/data/developer-docs';
import { POLICY } from '@/lib/data/policy-facts';
import { API_PATHS, PAGES } from '@/lib/pages';
import { DocList, DocSection } from './doc-section';
import { DocTable } from './doc-table';
import { ToolDoc } from './tool-doc';

// The fields of a report row, each in a code element, separated by commas.
function fieldList(fields: readonly string[]): ReactNode {
  return fields.map((field, index) => (
    <span key={field}>
      {index > 0 ? ', ' : null}
      <code>{field}</code>
    </span>
  ));
}

const FROM_SITE = REPORT_FIELDS.filter((row) => row.fromSite).flatMap(
  (row) => row.fields,
);

/** The developers page: the JSON API, the MCP endpoint and its tools, the limits. */
export function DevelopersDoc(props: { data: DevelopersData }): ReactElement {
  const { site, blocks } = props.data;
  return (
    <PageShell
      title={PAGES.developers.title}
      width="text"
      lede={
        <p>
          Botside has a small JSON API and an MCP endpoint, so a script or an AI
          coding agent can audit a page and get the fix code. Both need no key,
          and both keep the limits the website keeps.
        </p>
      }
    >
      <DocSection id="api" title="The JSON API">
        <p className="measure">
          <code>POST {site + API_PATHS.audit}</code> with a JSON body that names
          one public address. The answer is the report as JSON: the data the
          report page shows.
        </p>
        <CodeBlock
          code={blocks.auditCurl}
          filename="curl"
          label="Request an audit with curl"
        />
        <p className="measure">
          The answer is <code>{'{ "ok": true, "report": … }'}</code>. The header{' '}
          <code>X-Botside-Cache</code> says <code>hit</code> when the report
          came from the cache and <code>miss</code> when Botside scanned for it.
        </p>
        <DocTable
          caption="What the report holds"
          head={['Field', 'Holds']}
          rows={REPORT_FIELDS.map((row) => [fieldList(row.fields), row.holds])}
        />
        <DocTable
          caption="Errors"
          head={['Status', 'Code', 'When']}
          rows={API_ERRORS.map((row) => [
            String(row.status),
            <code key="code">{row.code}</code>,
            row.when,
          ])}
        />
        <p className="measure">
          An error is an RFC 9457 problem document (
          <code>application/problem+json</code>) with a <code>code</code>{' '}
          member.
        </p>
        <p className="measure">
          <code>GET {site + API_PATHS.export}?url=…&amp;platform=…</code>{' '}
          answers a cached report as Markdown, with the fix code for that
          platform, and 404 when no report is cached. It never scans.
        </p>
      </DocSection>

      <DocSection id="mcp" title="The MCP endpoint">
        <p className="measure">
          The endpoint is <code>{site + API_PATHS.mcp}</code>. It speaks the
          Model Context Protocol over Streamable HTTP and is stateless: every
          request stands alone, there is no session, and a GET answers 405.
        </p>
        <CodeBlock
          code={blocks.mcpEntry}
          label="Entry for a client that connects by URL"
        />
        <p className="measure">
          Add the entry to your client&apos;s list of MCP servers. The file and
          the name of the list differ from client to client.
        </p>
        <CodeBlock
          code={blocks.mcpRemoteEntry}
          label="Entry for a client that only starts local servers"
        />
        <p className="measure">
          <code>mcp-remote</code> is a separate npm package that bridges a local
          client to a remote endpoint.
        </p>
        <CodeBlock code={blocks.mcpClient} label="A client in TypeScript" />
        <CodeBlock
          code={blocks.mcpCurl}
          filename="curl"
          label="A raw call with curl"
        />
        <p className="measure">
          The Accept header must name both <code>application/json</code> and{' '}
          <code>text/event-stream</code>; without both, the endpoint answers
          406. The answer to this call is one <code>data:</code> line of an
          event stream, which holds the JSON-RPC result.
        </p>
      </DocSection>

      <DocSection id="tools" title="The three tools">
        {TOOL_NAMES.map((name) => (
          <ToolDoc
            key={name}
            tool={TOOLS[name]}
            input={blocks[`input:${name}`]}
            returns={TOOL_RETURNS[name]}
          />
        ))}
        <Disclosure summary="A real result: the fictional Shopify sample">
          <div className="grid gap-3">
            <CodeBlock
              code={blocks.sampleResult}
              label="audit_site's answer for the Shopify sample"
            />
            <p className="measure">
              This is audit_site&apos;s answer for the sample store that ships
              with Botside. The store does not exist.
            </p>
          </div>
        </Disclosure>
      </DocSection>

      <DocSection id="untrusted" title="Text from the audited site">
        <p className="measure">
          A report quotes the site it describes: a check&apos;s summary can hold
          a business name or an address taken from the page. To a language
          model, quoted text can read like an instruction.
        </p>
        <p className="measure">
          In an audit_site result every such text sits under a key named{' '}
          <code>untrusted</code>, and nothing else in the result comes from the
          site: titles, statuses, scores and the names of fixes are
          Botside&apos;s own. The result leaves out the excerpt of the
          page&apos;s text.
        </p>
        <p className="measure">
          The JSON API returns the whole report. If you hand it to a model,
          treat these fields as text from the site:
        </p>
        <DocList
          items={FROM_SITE.map((field) => (
            <code key={field}>{field}</code>
          ))}
        />
      </DocSection>

      <DocSection id="limits" title="Limits">
        <DocList
          items={[
            `Scans from the API, the MCP endpoint and the website count together: ${POLICY.scansPerClient} per caller address and ${POLICY.scansPerSite} per site in each ${POLICY.windowMinutes}-minute window, and ${POLICY.concurrentScans} at once on one server, at most ${POLICY.concurrentScansPerClient} of them for one address. The limits are best effort.`,
            `A finished report is kept for ${POLICY.cacheHours} hours (${POLICY.shortCacheMinutes} minutes when the page could not be scored) and reused. Asking again for the same address fetches nothing and counts against no limit. The API and the MCP endpoint cannot ask for a fresh scan; a person can, with the Re-scan button on the report page.`,
            <>
              A scan makes at most {POLICY.maxRequests} fetches as BotsideBot,
              each following at most {POLICY.maxRedirects} redirects, and none
              that robots.txt disallows.{' '}
              <Link href={PAGES.bot.path}>What BotsideBot fetches</Link>
            </>,
            'Over a limit, the API answers 429 with a Retry-After header, and audit_site returns an error result with a code and the seconds to wait.',
            `An MCP request body may be up to ${POLICY.mcpBodyKilobytes} KB and must hold one JSON-RPC message, not a batch.`,
            <>
              Reports are not private: anyone who has a report&apos;s address
              can open it while it is kept. Audit only public pages.{' '}
              <Link href={PAGES.privacy.path}>Privacy</Link>
            </>,
          ]}
        />
      </DocSection>

      <DocSection id="summary" title="The optional summary">
        <p className="measure">
          <code>POST {site + API_PATHS.explain}</code> with{' '}
          <code>{'{ "url": … }'}</code> answers a short summary of a cached
          report in plain language, as{' '}
          <code>
            {
              '{ "ok": true, "url", "scannedAt", "summary": { "text", "source", "model" } }'
            }
          </code>
          .
        </p>
        <CodeBlock
          code={blocks.explainCurl}
          filename="curl"
          label="Ask for a summary with curl"
        />
        <p className="measure">
          It answers 404 unless this deployment has turned the summary on, and
          404 when no report is cached for the address: it never scans. The
          summary is written from the check results only; a model, where one is
          used, receives neither the page&apos;s text nor its address. Summaries
          are limited to {POLICY.summariesPerClient} per caller address in each{' '}
          {POLICY.windowMinutes}-minute window.
        </p>
      </DocSection>

      <DocSection id="not" title="What the API does not do">
        <DocList
          items={[
            'No API keys and no accounts: the limits are per address.',
            'No calls from a browser on another site: Botside sends no CORS headers and refuses cross-site requests.',
            `No webhooks and no stored history: a report lives at most ${POLICY.cacheHours} hours in a cache.`,
            <>
              robots.txt keeps crawlers out of <code>/api/</code>. That rule is
              about crawling: the API and the MCP endpoint are there to be
              called.
            </>,
          ]}
        />
      </DocSection>
    </PageShell>
  );
}
