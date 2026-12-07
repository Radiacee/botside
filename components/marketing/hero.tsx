import Link from 'next/link';
import type { ReactElement } from 'react';
import { BotPanel } from '@/components/ui/bot-panel';
import { Cite } from '@/components/ui/cite';
import { FactChip } from '@/components/ui/fact-chip';
import { UrlForm } from '@/components/ui/url-form';
import { POLICY } from '@/lib/data/policy-facts';
import type { HeroDemo } from '@/lib/samples/hero';
import type { FactState } from '@/lib/types';

/**
 * The top of the landing page: the tagline, the scan form, and the two sides of the glass
 * for one product page. The left side is a drawing of what a shopper sees; the right side is
 * Botside's real output for the same page, from the Shopify sample.
 */
export function Hero(props: { demo: HeroDemo }): ReactElement {
  const { demo } = props;
  return (
    <div data-ui="hero-block" className="grid gap-12 md:gap-14">
      <header className="grid gap-7">
        <p className="label-mono flex items-center gap-2.5 text-ink-2">
          <span aria-hidden="true" className="size-2 bg-signal-ink" />
          AI-readiness, with the fix code
        </p>
        <h1 className="max-w-[13ch] text-[clamp(2.5rem,6vw,4.5rem)] leading-[1.02] font-extrabold tracking-[-0.03em]">
          See your site from the{' '}
          <span className="bg-bot px-[0.12em] font-mono font-semibold tracking-[-0.07em] text-bot-fg [box-decoration-break:clone]">
            bot side.
          </span>
        </h1>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-end lg:gap-14">
          <p className="measure text-[1.1875rem] leading-normal text-ink-2">
            AI crawlers fetch your HTML and do not run JavaScript{' '}
            <Cite ids={['vercel-ai-crawler']} />. Botside fetches your page the
            same way, shows you what arrived, and gives you copy-paste fixes for
            Shopify, WordPress, Webflow, Next.js or plain HTML.
          </p>
          <div className="grid gap-3">
            <UrlForm label="Page to check" submitLabel="Scan this page" />
            <p className="text-[0.875rem] text-ink-2">
              Free, no account. For one scan BotsideBot makes at most{' '}
              {POLICY.maxRequests} fetches, each following at most{' '}
              {POLICY.maxRedirects} redirects, and obeys robots.txt.
            </p>
          </div>
        </div>
      </header>

      <figure
        data-ui="hero"
        className="grid border-[1.5px] border-ink min-[900px]:grid-cols-2"
      >
        <HumanSide demo={demo} />
        <BotSide demo={demo} />
        <figcaption className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2 border-t-[1.5px] border-ink bg-paper px-5 py-4 text-[0.9375rem] text-ink-2 min-[900px]:col-span-2 md:px-8">
          <span className="max-w-[60ch]">
            Sample: {demo.brand}, a fictional Shopify store. The right side is
            Botside&apos;s real output for its product page.
          </span>
          <Link href={demo.sampleHref} className="font-semibold text-ink">
            Open the full sample report
          </Link>
        </figcaption>
      </figure>
    </div>
  );
}

// A side's label, in the small capitals of a lab report.
function SideLabel(props: {
  side: 'human' | 'bot';
  children: string;
}): ReactElement {
  return (
    <p
      className={`label-mono flex items-center gap-2.5 ${props.side === 'bot' ? 'text-bot-dim' : 'text-ink-2'}`}
    >
      <span
        aria-hidden="true"
        className={
          props.side === 'bot'
            ? 'size-2 bg-signal'
            : 'size-2 border-[1.5px] border-ink'
        }
      />
      {props.children}
    </p>
  );
}

// The product card a shopper sees, drawn with type and rules: an illustration, no control.
function HumanSide(props: { demo: HeroDemo }): ReactElement {
  const { demo } = props;
  return (
    <div
      data-ui="hero-human"
      className="grid grid-rows-[auto_1fr] gap-6 bg-paper p-5 md:p-8"
    >
      <SideLabel side="human">WHAT YOUR CUSTOMERS SEE</SideLabel>
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] self-start border border-rule-strong bg-paper">
        <CandleDrawing />
        <div className="grid content-start gap-3 p-4 md:p-6">
          <p className="label-mono text-ink-3">{demo.brand}</p>
          <p className="text-[clamp(1.25rem,2.4vw,1.625rem)] leading-[1.1] font-bold tracking-[-0.02em] [overflow-wrap:anywhere]">
            {demo.productName}
          </p>
          <p className="text-[1.125rem] font-semibold">{demo.price}</p>
          <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.875rem] text-ink-2">
            <span aria-hidden="true" className="flex gap-1">
              {[0, 1, 2, 3, 4].map((index) => (
                <span
                  key={index}
                  className="size-3 rounded-full border-[1.5px] border-ink-2"
                />
              ))}
            </span>
            Customer reviews
          </p>
          <span
            aria-hidden="true"
            className="label-mono mt-2 block rounded-xs bg-ink px-3 py-3 text-center text-paper"
          >
            Add to cart
          </span>
        </div>
      </div>
    </div>
  );
}

// A candle in a jar, in rules on a raised surface: the product photo of the card.
function CandleDrawing(): ReactElement {
  return (
    <div
      aria-hidden="true"
      className="relative flex min-h-40 items-end justify-center border-r border-rule bg-paper-2 pb-8"
    >
      <div className="flex w-[52%] max-w-[7.5rem] flex-col items-center">
        <span className="aspect-[1/2] w-[16%] rounded-[50%_50%_45%_45%/60%_60%_40%_40%] border-[1.5px] border-ink-2" />
        <span className="h-2.5 w-[1.5px] bg-ink" />
        <span className="relative block aspect-[5/6] w-full rounded-xs border-[1.5px] border-ink">
          <span className="absolute inset-x-0 top-[14%] border-t border-rule-strong" />
          <span className="absolute inset-x-[14%] top-[42%] bottom-[22%] border border-ink-2" />
        </span>
      </div>
      <span className="absolute inset-x-[10%] bottom-8 border-t border-ink-2" />
    </div>
  );
}

// What the crawler receives: the request, the text that arrived and the key facts.
function BotSide(props: { demo: HeroDemo }): ReactElement {
  const { demo } = props;
  return (
    <div
      data-ui="hero-bot"
      className="grid content-start gap-6 border-t border-ink bg-bot p-5 text-bot-fg md:p-8 min-[900px]:border-t-0 min-[900px]:border-l"
    >
      <SideLabel side="bot">WHAT THE BOT SEES</SideLabel>
      <div className="border border-bot-rule">
        <BotPanel
          label="The sample product page as a crawler receives it"
          title={`GET ${demo.path}`}
          meta={[demo.host]}
          motion="type"
        >
          <pre className="bot-text whitespace-pre-wrap [overflow-wrap:anywhere]">
            {demo.excerpt}
          </pre>
        </BotPanel>
      </div>
      {demo.chips.length === 0 ? null : (
        <div className="grid gap-3">
          <p className="label-mono text-bot-dim">Key facts</p>
          <ul className="flex flex-wrap gap-2">
            {demo.chips.map((chip) => (
              <li key={chip.label}>
                <FactChip
                  label={chip.label}
                  state={chipState(chip.state)}
                  stateLabel={chip.text}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// Reviews that never reach the HTML are shown with the mark of a missing fact.
function chipState(state: HeroDemo['chips'][number]['state']): FactState {
  return state === 'not-in-html' ? 'missing' : state;
}
