import { describe, expect, it } from 'vitest';
import { POLICY } from '@/lib/data/policy-facts';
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

  it('describes the fetches in the order collection makes them, with true limits', () => {
    const $ = renderHtml(<MethodologyPage />);
    const text = $('#what p').first().text().replace(/\s+/g, ' ');
    expect(text).toContain(
      "Botside first reads the site's robots.txt, then requests your page as BotsideBot: a plain GET, no cookies, no JavaScript.",
    );
    expect(text).toContain(
      `It also asks for the page a second time as Markdown, unless the page ended on another site whose robots.txt it has not read, and reads the sitemap and a few small files: at most ${POLICY.maxRequests} fetches, each following at most ${POLICY.maxRedirects} redirects, and none that robots.txt disallows.`,
    );
    expect($('#limits').text()).not.toMatch(/fetches once/);
  });

  it('names the sources once, in the section heading', () => {
    const $ = renderHtml(<MethodologyPage />);
    expect(
      $('#sources')
        .text()
        .match(/Sources/g),
    ).toHaveLength(1);
    expect($('#sources [data-ui="sources"] a').length).toBeGreaterThan(0);
  });
});
