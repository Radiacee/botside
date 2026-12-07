import type { ReactElement } from 'react';
import { ButtonLink } from '@/components/ui/button';
import { AUTHOR } from '@/lib/config';
import { MarketingSection } from './section';

/** Who builds Botside, and how to have the fixes done. */
export function AuthorCta(): ReactElement {
  return (
    <MarketingSection id="author" title={`Built by ${AUTHOR.name}`}>
      <div className="grid justify-items-start gap-6">
        <p className="measure text-[1.1875rem] leading-normal">
          Botside is built by {AUTHOR.name}, a web developer who works on
          Shopify, Webflow, WordPress and Next.js sites. If you would rather
          have these fixes done for you:
        </p>
        <ButtonLink href={AUTHOR.hireUrl}>Hire the author</ButtonLink>
      </div>
    </MarketingSection>
  );
}
