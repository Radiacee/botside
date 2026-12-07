import { describe, expect, it } from 'vitest';
import { POLICY } from '@/lib/data/policy-facts';
import {
  CAPPED_FACTS,
  EMPTY_FACTS,
  FACTS,
  FACTS_FALLBACK,
  FIVE_FIXES_FACTS,
  ONE_FIX_FACTS,
} from '@/test/helpers/explain-facts';
import { fallbackSummary } from './fallback';

describe('fallbackSummary', () => {
  it('writes the hand-built facts as the measured text', () => {
    expect(fallbackSummary(FACTS)).toBe(FACTS_FALLBACK);
  });

  it('follows the score with the cap', () => {
    expect(fallbackSummary(CAPPED_FACTS)).toMatch(
      new RegExp(
        `^Botside scored this page ${POLICY.criticalCap} out of 100 for Reach and Read, from 15 of 16 checks\\. A failed critical check caps the score at ${POLICY.criticalCap}\\. 2 scored checks`,
      ),
    );
  });

  it('says why a page could not be scored, and how little an empty fix list then means', () => {
    expect(fallbackSummary(EMPTY_FACTS)).toBe(
      'Botside could not score this page, because too few of the checks could be completed. With no score, the fix list covers only the scored checks Botside could complete, and none of them needs fixing.',
    );
  });

  it('points at the checks that could not be assessed when a page could not be scored', () => {
    const notAssessed = FACTS.sections.notAssessed;
    expect(notAssessed.length).toBeGreaterThan(0);
    expect(
      fallbackSummary({
        ...EMPTY_FACTS,
        sections: { ...EMPTY_FACTS.sections, notAssessed },
      }),
    ).toBe(
      'Botside could not score this page, because too few of the checks could be completed. With no score, the fix list covers only the scored checks Botside could complete, and none of them needs fixing. The report lists the checks that could not be assessed.',
    );
  });

  it('says nothing needs fixing only beside a score', () => {
    const text = fallbackSummary({
      ...FACTS,
      sections: { ...FACTS.sections, fixList: [], google: [] },
    });
    expect(text).toBe(
      'Botside scored this page 62 out of 100 for Reach and Read, from 15 of 16 checks. Nothing in the scored checks needs fixing.',
    );
  });

  it('names one check, and a merchant listing that passed', () => {
    expect(fallbackSummary(ONE_FIX_FACTS)).toBe(
      'Botside scored this page 62 out of 100 for Reach and Read, from 15 of 16 checks. 1 scored check needs fixing: "Product facts are readable" (warning). The report shows what to change. The product data has what Google requires for merchant listings, which Botside reports outside the score.',
    );
  });

  it('names at most three checks', () => {
    expect(fallbackSummary(FIVE_FIXES_FACTS)).toContain(
      '5 scored checks need fixing, the most important first: "Bots can load the page" (fail), "robots.txt lets AI search bots in" (fail), "The page can be indexed and quoted" (fail) and 2 more. The report shows what to change.',
    );
  });

  it('says nothing of Google when the listing check neither passed nor failed', () => {
    const text = fallbackSummary({
      ...FACTS,
      sections: {
        ...FACTS.sections,
        google: [
          {
            id: 'google.product-listing',
            status: 'na',
            onSampledProductPage: false,
          },
        ],
      },
    });
    expect(text).not.toContain('Google');
    expect(text.endsWith('The report shows what to change.')).toBe(true);
  });
});
