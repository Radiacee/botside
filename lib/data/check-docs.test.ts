import { describe, expect, it } from 'vitest';
import { CHECK_IDS } from '../ids';
import { CHECK_DOCS } from './check-docs';
import { POLICY } from './policy-facts';

const FIELDS = ['tests', 'decides', 'limits'] as const;

describe('CHECK_DOCS', () => {
  it('has the three texts of every check, and no others', () => {
    expect(Object.keys(CHECK_DOCS).toSorted()).toEqual(
      [...CHECK_IDS].toSorted(),
    );
    for (const id of CHECK_IDS) {
      expect(Object.keys(CHECK_DOCS[id]).toSorted(), id).toEqual(
        [...FIELDS].toSorted(),
      );
    }
  });

  it('keeps each text between 40 and 420 characters, ending with a full stop', () => {
    for (const id of CHECK_IDS) {
      for (const field of FIELDS) {
        const text = CHECK_DOCS[id][field];
        const where = `${id} ${field}`;
        expect(text.length, where).toBeGreaterThanOrEqual(40);
        expect(text.length, where).toBeLessThanOrEqual(420);
        expect(text.endsWith('.'), where).toBe(true);
      }
    }
  });

  it('names an outcome in every decides text', () => {
    for (const id of CHECK_IDS) {
      expect(CHECK_DOCS[id].decides, id).toMatch(
        /Pass|Warning|Fail|[Ii]nformational/,
      );
    }
  });

  it('says the page is requested with a plain GET, since the Markdown probe fetches it again', () => {
    expect(CHECK_DOCS['reach.fetch'].tests).toBe(
      'Botside requests the page as BotsideBot: a plain GET, no cookies, no JavaScript, and looks at what comes back.',
    );
    expect(CHECK_DOCS['reach.fetch'].tests).toContain('a plain GET');
    expect(CHECK_DOCS['reach.fetch'].tests).not.toContain('one GET');
  });

  it('says what makes a UCP profile valid, and when the Markdown probe is not sent', () => {
    expect(
      CHECK_DOCS['agents.ucp-profile'].limits.endsWith(
        ' A profile counts as valid when it is JSON with a ucp object that names a version. Botside lists the capabilities it can read by name, and says so when it finds none.',
      ),
    ).toBe(true);
    expect(
      CHECK_DOCS['agents.markdown-negotiation'].limits.endsWith(
        ' The request is not sent when robots.txt disallows the page, or when the page ended on another site whose robots.txt Botside did not read.',
      ),
    ).toBe(true);
  });

  it('says what the method cannot see where it matters most', () => {
    expect(CHECK_DOCS['reach.fetch'].limits).toContain('unverified');
    expect(CHECK_DOCS['agents.discovery-files'].limits).toContain(
      'never fetched',
    );
  });

  it('says where the product checks read, and when they do not apply', () => {
    expect(CHECK_DOCS['read.reviews-visible'].tests).toContain(
      'on a product page, or on the sampled one',
    );
    expect(CHECK_DOCS['read.reviews-visible'].decides).toContain(
      'Not applicable without a known widget, or on a site that sells nothing.',
    );
    expect(CHECK_DOCS['agents.ucp-profile'].decides).toContain(
      'not applicable on a site that sells nothing',
    );
    expect(CHECK_DOCS['agents.ucp-profile'].decides).not.toContain('Always');
  });

  it('interpolates every placeholder', () => {
    for (const id of CHECK_IDS) {
      for (const field of FIELDS) {
        expect(CHECK_DOCS[id][field], `${id} ${field}`).not.toContain('{');
        expect(CHECK_DOCS[id][field], `${id} ${field}`).not.toContain('}');
      }
    }
  });

  it('takes its numbers from POLICY', () => {
    expect(CHECK_DOCS['reach.redirects-canonical'].decides).toContain(
      `more than ${String(POLICY.redirectsOk)} redirects`,
    );
    expect(CHECK_DOCS['read.raw-text'].decides).toContain(
      `fewer than ${String(POLICY.thinTextWords)} words`,
    );
    expect(CHECK_DOCS['read.raw-text'].limits).toContain(
      `larger than ${String(POLICY.maxHtmlMegabytes)} MB`,
    );
  });
});
