import { describe, expect, it } from 'vitest';
import { renderHtml } from '@/test/helpers/render';
import MethodologyPage from './page';

describe('MethodologyPage', () => {
  it('says who sets the merchant-listing rules, and cites the source after the claim', () => {
    const $ = renderHtml(<MethodologyPage />);
    const text = $('#outside p').first().text().replace(/\s+/g, ' ');
    expect(text).toContain(
      "Google's merchant-listing rules have their own panel. Google sets them for its own results Google Search Central, and a controlled study found no measurable effect of schema markup on AI citations Ahrefs.",
    );
    expect(text).not.toContain("Google's Google");
  });
});
