import { cacheLife } from 'next/cache';
import type { ReactElement, ReactNode } from 'react';
import { BotPanel } from '@/components/ui/bot-panel';
import { ButtonLink, SubmitButton } from '@/components/ui/button';
import { Cite } from '@/components/ui/cite';
import { CodeBlock } from '@/components/ui/code-block';
import { CopyButton } from '@/components/ui/copy-button';
import { Disclosure } from '@/components/ui/disclosure';
import { FactChip } from '@/components/ui/fact-chip';
import { Notice } from '@/components/ui/notice';
import { PageShell } from '@/components/ui/page-shell';
import { PlatformTabs } from '@/components/ui/platform-tabs';
import { PrintButton } from '@/components/ui/print-button';
import { SnippetBlock } from '@/components/ui/snippet';
import { SourceList } from '@/components/ui/source-list';
import { Stamp } from '@/components/ui/stamp';
import { StatusPill } from '@/components/ui/status-pill';
import { UrlForm } from '@/components/ui/url-form';
import { SOURCES } from '@/lib/data/sources';
import { TOKENS, type TokenName } from '@/lib/design/tokens';
import { highlight } from '@/lib/highlight';
import { PLATFORMS, type SourceId } from '@/lib/ids';
import { PAGES, reportPath } from '@/lib/pages';
import { FACT_STATE_LABELS } from '@/lib/report/labels';
import type {
  HighlightedCode,
  PlatformTab,
  SnippetLang,
  SourceView,
} from '@/lib/report/view-types';
import type { EvidenceLevel, FactState, Status } from '@/lib/types';
import { pageMetadata } from '../_lib/metadata';

export const ensureStatic = 'navigation';

export const metadata = pageMetadata({ ...PAGES.styleguide, index: false });

const LEVELS: EvidenceLevel[] = ['required', 'strong', 'emerging', 'unproven'];
const STATUSES: Status[] = ['pass', 'warn', 'fail', 'info', 'na', 'unknown'];
const FACT_STATES: FactState[] = ['found', 'jsonld-only', 'missing', 'unknown'];
const SCOPES: Record<EvidenceLevel, string> = {
  required: 'Google merchant listings require it.',
  strong: 'Measured on the HTML a crawler receives.',
  emerging: 'A published specification with early adoption.',
  unproven: 'Recommended widely; no measured effect.',
};
const PLATFORM_LABELS: Record<(typeof PLATFORMS)[number], string> = {
  shopify: 'Shopify',
  wordpress: 'WordPress',
  webflow: 'Webflow',
  nextjs: 'Next.js',
  html: 'HTML',
};
const SAMPLE_URL = 'https://lumen-candle.example/products/amber-glow-candle';

// One swatch per token; the class names are written out so that Tailwind finds them.
const SWATCHES: { name: TokenName; className: string }[] = [
  { name: 'paper', className: 'bg-paper' },
  { name: 'paper-2', className: 'bg-paper-2' },
  { name: 'paper-3', className: 'bg-paper-3' },
  { name: 'ink', className: 'bg-ink' },
  { name: 'ink-2', className: 'bg-ink-2' },
  { name: 'ink-3', className: 'bg-ink-3' },
  { name: 'rule', className: 'bg-rule' },
  { name: 'rule-strong', className: 'bg-rule-strong' },
  { name: 'signal', className: 'bg-signal' },
  { name: 'signal-ink', className: 'bg-signal-ink' },
  { name: 'signal-wash', className: 'bg-signal-wash' },
  { name: 'warn-ink', className: 'bg-warn-ink' },
  { name: 'warn-wash', className: 'bg-warn-wash' },
  { name: 'fail-ink', className: 'bg-fail-ink' },
  { name: 'fail-wash', className: 'bg-fail-wash' },
  { name: 'bot', className: 'bg-bot' },
  { name: 'bot-2', className: 'bg-bot-2' },
  { name: 'bot-rule', className: 'bg-bot-rule' },
  { name: 'bot-fg', className: 'bg-bot-fg' },
  { name: 'bot-dim', className: 'bg-bot-dim' },
  { name: 'bot-warn', className: 'bg-bot-warn' },
  { name: 'bot-fail', className: 'bg-bot-fail' },
  { name: 'code-soft', className: 'bg-code-soft' },
  { name: 'code-punct', className: 'bg-code-punct' },
];

const CODE: Record<'liquid' | 'php' | 'tsx' | 'txt', string> = {
  liquid: [
    '{% comment %} Keep the rules Shopify writes, then add one group. {% endcomment %}',
    '{% for group in robots.default_groups %}',
    '  {{- group.user_agent }}',
    '  {%- for rule in group.rules -%}',
    '    {{ rule }}',
    '  {%- endfor -%}',
    '  {%- if group.sitemap != blank -%}',
    '    {{ group.sitemap }}',
    '  {%- endif -%}',
    '{% endfor %}',
    '',
    'User-agent: OAI-SearchBot',
    'Allow: /',
    '',
  ].join('\n'),
  php: [
    '<?php',
    '// Print the product data in the page head, once per product page.',
    "add_action( 'wp_head', function () {",
    '  if ( ! is_product() ) {',
    '    return;',
    '  }',
    '  $product = wc_get_product( get_the_ID() );',
    "  $data    = array( 'name' => $product->get_name(), 'sku' => $product->get_sku() );",
    '  printf( \'<script type="application/ld+json">%s</script>\', wp_json_encode( $data ) );',
    '} );',
    '',
  ].join('\n'),
  tsx: [
    "import { getProduct } from '@/lib/catalog';",
    '',
    '// Render the price on the server, so a crawler that runs no JavaScript reads it.',
    'export default async function ProductPage({ params }: { params: Promise<{ handle: string }> }) {',
    '  const product = await getProduct((await params).handle);',
    '  return (',
    '    <article>',
    '      <h1>{product.title}</h1>',
    '      <p className="price">{product.price.formatted}</p>',
    '    </article>',
    '  );',
    '}',
    '',
  ].join('\n'),
  txt: [
    'User-agent: OAI-SearchBot',
    'Allow: /',
    '',
    'User-agent: PerplexityBot',
    'Allow: /',
    '',
    'Sitemap: https://your-site.example/sitemap.xml',
    '',
  ].join('\n'),
};

/** The style guide's code, highlighted once: Shiki reads the clock, so it runs in a cache scope (U5). */
async function specimens(): Promise<
  Record<keyof typeof CODE, HighlightedCode>
> {
  'use cache';
  cacheLife('max');
  const entries = await Promise.all(
    (Object.keys(CODE) as (keyof typeof CODE)[]).map(async (lang) => {
      const code = CODE[lang];
      const highlighted: HighlightedCode = {
        lang: lang satisfies SnippetLang,
        code,
        html: await highlight(code, lang),
      };
      return [lang, highlighted] as const;
    }),
  );
  return Object.fromEntries(entries) as Record<
    keyof typeof CODE,
    HighlightedCode
  >;
}

function sourceView(id: SourceId): SourceView {
  const { title, publisher, url, confidence } = SOURCES[id];
  return { id, title, publisher, url, searchLevel: confidence === 'search' };
}

const TABS: PlatformTab[] = PLATFORMS.map((platform) => ({
  platform,
  label: PLATFORM_LABELS[platform],
  href: reportPath(SAMPLE_URL, {
    platform: platform === 'shopify' ? null : platform,
  }),
  current: platform === 'wordpress',
  detected: platform === 'shopify',
}));

const SECTIONS = [
  ['tokens', 'Colour tokens'],
  ['type', 'Type'],
  ['stamps', 'Evidence stamps'],
  ['pills', 'Status pills'],
  ['bot-panels', 'Bot panels'],
  ['code-blocks', 'Code blocks'],
  ['tabs', 'Platform tabs'],
  ['disclosures', 'Disclosures'],
  ['snippets', 'Snippets'],
  ['sources', 'Sources and citations'],
  ['url-form', 'Address form'],
  ['buttons', 'Buttons'],
  ['notices', 'Notices'],
  ['fact-chips', 'Fact chips'],
  ['actions', 'Copy and print'],
] as const;
type SectionId = (typeof SECTIONS)[number][0];

export default async function StyleguidePage(): Promise<ReactElement> {
  const code = await specimens();
  return (
    <PageShell
      title="Style guide"
      width="wide"
      lede="Every interface part of Botside in every state, on one page: the human side on paper, the bot side behind the glass."
    >
      <nav aria-label="Style guide sections" className="mb-14">
        <ol className="label-mono grid grid-cols-1 gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
          {SECTIONS.map(([id, title], index) => (
            <li key={id} className="border-b border-rule">
              <a
                href={`#${id}`}
                className="flex gap-3 py-2 text-ink-2 no-underline hover:text-ink"
              >
                <span className="text-ink-3">{number(index)}</span>
                {title}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <Section
        id="tokens"
        note="Each colour of lib/design/tokens.ts. Amber and red mean a warning or a failure, and nothing else."
      >
        <ul className="grid grid-cols-2 gap-px border border-rule bg-rule sm:grid-cols-3 lg:grid-cols-4">
          {SWATCHES.map(({ name, className }) => (
            <li key={name} className="bg-paper p-3">
              <span
                aria-hidden="true"
                className={`mb-2 block h-10 border border-rule ${className}`}
              />
              <span className="block font-mono text-[0.8125rem] font-semibold">
                {name}
              </span>
              <span className="block font-mono text-[0.75rem] text-ink-2">
                {TOKENS[name]}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section
        id="type"
        note="Bricolage Grotesque for what a person reads; JetBrains Mono for the bot side, code and labels."
      >
        <div className="grid gap-6">
          <p className="text-[clamp(2.5rem,6vw,4.5rem)] leading-[1.02] font-extrabold tracking-[-0.03em]">
            See the page a bot gets.
          </p>
          <h3>A third-level heading names a part of a section</h3>
          <p className="measure">
            Body text is set at seventeen pixels with a generous line height and
            a measure that stays readable. Links are ink with a{' '}
            <a href="#type">green underline</a>, and code inside a sentence
            looks like <code>robots.txt</code>.
          </p>
          <p className="label-mono text-ink-2">A label in small capitals</p>
          <p className="bot-text bg-bot px-4 py-3 text-bot-fg">
            GET / HTTP/1.1 · BotsideBot reads the HTML as sent
          </p>
        </div>
      </Section>

      <Section
        id="stamps"
        note="A stamp says how strong the evidence behind a check is. The four levels differ by border as well as by colour."
      >
        <div className="grid gap-8">
          <Specimen title="Without a scope">
            <div className="flex flex-wrap gap-6">
              {LEVELS.map((level) => (
                <Stamp key={level} level={level} />
              ))}
            </div>
          </Specimen>
          <Specimen title="With a scope">
            <ul className="grid gap-4">
              {LEVELS.map((level) => (
                <li key={level}>
                  <Stamp level={level} scope={SCOPES[level]} />
                </li>
              ))}
            </ul>
          </Specimen>
        </div>
      </Section>

      <Section
        id="pills"
        note="A glyph and a word for each status: never colour alone."
      >
        <div className="flex flex-wrap gap-3">
          {STATUSES.map((status) => (
            <StatusPill key={status} status={status} />
          ))}
        </div>
      </Section>

      <Section
        id="bot-panels"
        note="What a bot receives sits behind the glass. The scanline and the reveal run once, and never under reduced motion."
      >
        <div className="grid gap-6">
          <Specimen title="Still">
            <BotPanel
              label="Page text as a crawler receives it"
              title="What the bot reads"
              meta={['200 OK', 'text/html']}
            >
              <BotSample />
            </BotPanel>
          </Specimen>
          <div className="grid gap-6 lg:grid-cols-2">
            <Specimen title="Scanline">
              <BotPanel
                label="Scanned page text"
                title="Scanning"
                meta={['robots.txt allowed']}
                motion="scan"
              >
                <BotSample />
              </BotPanel>
            </Specimen>
            <Specimen title="Typewriter reveal">
              <BotPanel
                label="Revealed page text"
                title="Received"
                meta={['html']}
                motion="type"
              >
                <BotSample />
              </BotPanel>
            </Specimen>
          </div>
        </div>
      </Section>

      <Section
        id="code-blocks"
        note="Fix code from Botside, highlighted on the server. Keywords and tags are green, strings pale green, comments dim."
      >
        <div className="grid gap-6">
          <Specimen title="Liquid, with a file name">
            <CodeBlock
              code={code.liquid}
              filename="templates/robots.txt.liquid"
              label="Shopify robots.txt template"
            />
          </Specimen>
          <Specimen title="Liquid, without a file name">
            <CodeBlock code={code.liquid} label="Liquid template" />
          </Specimen>
          <div className="grid gap-6 lg:grid-cols-2">
            <Specimen title="PHP, with a file name">
              <CodeBlock
                code={code.php}
                filename="functions.php"
                label="WordPress theme function"
              />
            </Specimen>
            <Specimen title="PHP, without a file name">
              <CodeBlock code={code.php} label="PHP code" />
            </Specimen>
            <Specimen title="TSX, with a file name">
              <CodeBlock
                code={code.tsx}
                filename="app/products/[handle]/page.tsx"
                label="Next.js product page"
              />
            </Specimen>
            <Specimen title="TSX, without a file name">
              <CodeBlock code={code.tsx} label="TSX code" />
            </Specimen>
            <Specimen title="Text, with a file name">
              <CodeBlock
                code={code.txt}
                filename="robots.txt"
                label="robots.txt rules"
              />
            </Specimen>
            <Specimen title="Text, without a file name">
              <CodeBlock code={code.txt} label="Plain text rules" />
            </Specimen>
          </div>
        </div>
      </Section>

      <Section
        id="tabs"
        note="Links, not scripts: each platform is its own address. The current one is underlined; the detected one is tagged."
      >
        <PlatformTabs tabs={TABS} label="Fix code for" />
      </Section>

      <Section
        id="disclosures"
        note="Native details elements: they open without JavaScript and print open."
      >
        <div>
          <Disclosure summary="Why this matters (open)" open>
            <p className="measure">
              A crawler that runs no JavaScript reads only the HTML the server
              sends.
            </p>
          </Disclosure>
          <Disclosure summary="How Botside measured it (closed)">
            <p className="measure" data-part="closed-content">
              Botside fetched the page once, with its own user agent, and read
              the HTML without running any script.
            </p>
          </Disclosure>
        </div>
      </Section>

      <Section
        id="snippets"
        note="One platform's version of a fix: code with what to check first, or numbered steps."
      >
        <div className="grid gap-8">
          <Specimen title="Code snippet">
            <SnippetBlock
              label="Shopify robots.txt template"
              snippet={{
                kind: 'code',
                platform: 'shopify',
                filename: 'templates/robots.txt.liquid',
                code: code.liquid,
                caveats: [
                  'A custom template replaces the file Shopify generates; keep its default groups.',
                  'Open https://your-store.example/robots.txt after publishing and read it.',
                ],
              }}
            />
          </Specimen>
          <Specimen title="Instructions snippet">
            <SnippetBlock
              label="Webflow robots.txt rules"
              snippet={{
                kind: 'instructions',
                platform: 'webflow',
                steps: [
                  [
                    { kind: 'text', text: 'Open ' },
                    { kind: 'code', text: 'Site settings' },
                    { kind: 'text', text: ', then SEO.' },
                  ],
                  [
                    { kind: 'text', text: 'Paste the rules below into ' },
                    { kind: 'code', text: 'robots.txt' },
                    { kind: 'text', text: '.' },
                  ],
                  [{ kind: 'text', text: 'Publish the site.' }],
                ],
                blocks: [code.txt],
                caveats: [
                  'Webflow serves the file only on a published custom domain.',
                ],
              }}
            />
          </Specimen>
        </div>
      </Section>

      <Section
        id="sources"
        note="A claim about crawlers or studies links its source. A source known only from a search summary carries a dagger."
      >
        <div className="grid gap-6">
          <p className="measure">
            robots.txt is a request, not a lock: a crawler chooses to follow it{' '}
            <Cite ids={['rfc9309']} />. Shopify writes the file from a template
            a store can edit <Cite ids={['shopify-robots', 'rfc9309']} />.
          </p>
          <SourceList
            sources={[
              sourceView('shopify-robots'),
              sourceView('ahrefs-schema-study'),
            ]}
          />
        </div>
      </Section>

      <Section
        id="url-form"
        note="A plain GET form to the report page: one field, one button."
      >
        <div className="max-w-[40rem]">
          <UrlForm />
        </div>
      </Section>

      <Section
        id="buttons"
        note="Primary is the one action of a view; secondary is everything else."
      >
        <div className="grid gap-4">
          <div className="flex flex-wrap gap-4">
            <ButtonLink href={PAGES.methodology.path}>
              Read the method
            </ButtonLink>
            <ButtonLink href={PAGES.about.path} variant="secondary">
              About Botside
            </ButtonLink>
          </div>
          <div className="flex flex-wrap gap-4">
            <SubmitButton>Audit this page</SubmitButton>
            <SubmitButton variant="secondary">Scan again</SubmitButton>
          </div>
        </div>
      </Section>

      <Section
        id="notices"
        note="A note on paper; the warning tone is for warnings only."
      >
        <div className="grid gap-4">
          <Notice>This report is a cached copy. A new scan replaces it.</Notice>
          <Notice tone="warn">
            robots.txt could not be read, so Botside treated every page as
            disallowed.
          </Notice>
        </div>
      </Section>

      <Section
        id="fact-chips"
        note="One fact a bot reads from the page, with a mark and the words."
      >
        <div className="flex flex-wrap gap-3">
          {FACT_STATES.map((state, index) => (
            <FactChip
              key={state}
              label={['Price', 'Availability', 'Rating', 'Brand'][index]}
              state={state}
              stateLabel={FACT_STATE_LABELS[state]}
            />
          ))}
        </div>
      </Section>

      <Section
        id="actions"
        note="Need JavaScript, so they are hidden without it."
      >
        <div className="flex flex-wrap items-center gap-6">
          <CopyButton
            label="Copy the sample address"
            text="https://lumen-candle.example/"
          />
          <PrintButton label="Print this page" />
        </div>
      </Section>
    </PageShell>
  );
}

function Section(props: {
  id: SectionId;
  note: string;
  children: ReactNode;
}): ReactElement {
  const index = SECTIONS.findIndex(([id]) => id === props.id);
  const title = SECTIONS[index][1];
  return (
    <section
      id={props.id}
      aria-labelledby={`${props.id}-title`}
      className="grid scroll-mt-6 gap-6 border-t-[1.5px] border-ink py-10 lg:grid-cols-[14rem_1fr] lg:gap-10"
    >
      <div>
        <p className="label-mono mb-2 text-ink-3" aria-hidden="true">
          § {number(index)}
        </p>
        <h2 id={`${props.id}-title`}>{title}</h2>
        <p className="mt-3 text-[0.9375rem] leading-normal text-ink-2">
          {props.note}
        </p>
      </div>
      <div className="min-w-0">{props.children}</div>
    </section>
  );
}

function Specimen(props: { title: string; children: ReactNode }): ReactElement {
  return (
    <div className="grid min-w-0 gap-3">
      <h3 className="label-mono text-ink-2">{props.title}</h3>
      {props.children}
    </div>
  );
}

function BotSample(): ReactElement {
  return (
    <div className="grid gap-2">
      <p>
        <span className="text-signal">title</span> Amber Glow Candle · Lumen
        Candle Co.
      </p>
      <p>
        <span className="text-signal">h1</span> Amber Glow Candle
      </p>
      <p>
        <span className="text-signal">meta</span> <code>robots</code> index,
        follow
      </p>
      <p className="text-bot-dim">
        Hand-poured soy wax with amber and cedar. Burns for about forty hours.
      </p>
      <p>
        <span className="text-signal">price</span> 28.00 EUR{' '}
        <span className="text-bot-warn">▲ only in structured data</span>
      </p>
      <p>
        <span className="text-signal">reviews</span>{' '}
        <span className="text-bot-fail">✕ not in the HTML</span>
      </p>
    </div>
  );
}

function number(index: number): string {
  return String(index + 1).padStart(2, '0');
}
