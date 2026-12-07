import { describe, expect, it } from 'vitest';
import { renderHtml } from '@/test/helpers/render';
import ToolsPage from './page';

const ABOUT_GENERATORS =
  'Each generator writes the general version of a fix: the code a report would offer, with nothing in it that only a scan could know. Choose a platform and the options, and the page builds the result from its own address: it fetches nothing, and a result can be bookmarked or shared as a link. To see which fixes a real page needs, scan it; the report then fills in what it found on that page.';

describe('ToolsPage', () => {
  it('says what a generator writes, after the list', () => {
    const $ = renderHtml(<ToolsPage />);
    const after = $('[data-part="tools"]').nextAll('p');
    expect(after).toHaveLength(1);
    expect(after.text().replace(/\s+/g, ' ')).toBe(ABOUT_GENERATORS);
  });
});
