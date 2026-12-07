import { describe, expect, it } from 'vitest';
import { POLICY } from '@/lib/data/policy-facts';
import { CATALOG_GAP_IDS, FETCH_IDS, GROUPS, type Group } from '@/lib/ids';
import type { Weight } from '@/lib/types';
import { S8_WORDS } from '@/test/helpers/fix-contract';
import { HOSTILE } from '@/test/helpers/fix-context';
import {
  CATALOG_NOTICES,
  CONFIDENCE_LABELS,
  EFFORT_LABELS,
  EVIDENCE_LABELS,
  EVIDENCE_MEANINGS,
  FACT_STATE_LABELS,
  FETCH_FAILURE_LABELS,
  FETCH_LABELS,
  FIELD_STATE_LABELS,
  GAP_LABELS,
  GROUP_LABELS,
  PRODUCT_PROPERTY_LABELS,
  ROLE_LABELS,
  STATUS_LABELS,
  SUMMARY_NOTICES,
  SUMMARY_SOURCE_NOTES,
  anchorFor,
  formatBytes,
  formatMs,
  formatScannedAt,
  propertyLabel,
  refusalMessage,
  waitText,
  weightNote,
} from './labels';

const LABEL_OBJECTS = {
  STATUS_LABELS,
  EVIDENCE_LABELS,
  FACT_STATE_LABELS,
  FIELD_STATE_LABELS,
  FETCH_LABELS,
  FETCH_FAILURE_LABELS,
  EFFORT_LABELS,
  ROLE_LABELS,
  GROUP_LABELS,
  GAP_LABELS,
  CONFIDENCE_LABELS,
  CATALOG_NOTICES,
  PRODUCT_PROPERTY_LABELS,
  SUMMARY_NOTICES,
  SUMMARY_SOURCE_NOTES,
};

/** Every string a label object holds, EVIDENCE_MEANINGS included. */
function allLabels(): [string, string][] {
  const entries: [string, string][] = Object.entries(LABEL_OBJECTS).flatMap(
    ([name, labels]) =>
      Object.entries(labels).map(([key, value]): [string, string] => [
        `${name}.${key}`,
        value,
      ]),
  );
  for (const [level, { meaning, scoreEffect }] of Object.entries(
    EVIDENCE_MEANINGS,
  )) {
    entries.push([`EVIDENCE_MEANINGS.${level}.meaning`, meaning]);
    entries.push([`EVIDENCE_MEANINGS.${level}.scoreEffect`, scoreEffect]);
  }
  return entries;
}

describe('the label objects', () => {
  it('have a non-empty entry for every member of their union', () => {
    // The Record types make a missing key a type error; this pins the counts.
    expect(Object.keys(STATUS_LABELS)).toHaveLength(6);
    expect(Object.keys(EVIDENCE_LABELS)).toHaveLength(4);
    expect(Object.keys(EVIDENCE_MEANINGS)).toHaveLength(4);
    expect(Object.keys(FACT_STATE_LABELS)).toHaveLength(4);
    expect(Object.keys(FIELD_STATE_LABELS)).toHaveLength(3);
    expect(Object.keys(FETCH_LABELS)).toEqual([...FETCH_IDS]);
    expect(Object.keys(FETCH_FAILURE_LABELS)).toHaveLength(12);
    expect(Object.keys(EFFORT_LABELS)).toHaveLength(3);
    expect(Object.keys(ROLE_LABELS)).toHaveLength(3);
    expect(Object.keys(GROUP_LABELS)).toEqual([...GROUPS]);
    expect(Object.keys(GAP_LABELS)).toEqual([...CATALOG_GAP_IDS]);
    expect(Object.keys(CONFIDENCE_LABELS)).toHaveLength(3);
    expect(Object.keys(CATALOG_NOTICES)).toHaveLength(4);
    expect(Object.keys(PRODUCT_PROPERTY_LABELS)).toHaveLength(13);
    for (const [name, value] of allLabels()) {
      expect(value.trim(), name).not.toBe('');
    }
  });

  it('hold the plan’s wording', () => {
    expect(STATUS_LABELS.na).toBe('Not applicable');
    expect(EVIDENCE_LABELS.emerging).toBe('EMERGING');
    expect(EVIDENCE_MEANINGS.unproven).toEqual({
      meaning: 'Widely recommended, but studies show no measurable effect.',
      scoreEffect: 'Never scored',
    });
    expect(FACT_STATE_LABELS['jsonld-only']).toBe('only in structured data');
    expect(FIELD_STATE_LABELS.unknown).toBe('not read');
    expect(FETCH_LABELS.productPage).toBe('Sampled product page');
    expect(FETCH_FAILURE_LABELS['robots-disallowed']).toBe(
      'not fetched: robots.txt disallows it',
    );
    expect(EFFORT_LABELS['half-day']).toBe('About half a day');
    expect(ROLE_LABELS.content).toBe('For whoever writes the content');
    expect(GROUP_LABELS.google).toBe('Google eligibility');
    expect(GAP_LABELS['missing-barcode']).toBe('a variant without a barcode');
    expect(CONFIDENCE_LABELS.low).toBe('low confidence');
    expect(CATALOG_NOTICES['no-report']).toBe(
      'No report was cached for this address, so the sample was not taken. When a report of this address is ready, ask for the sample again with the button below.',
    );
    expect(PRODUCT_PROPERTY_LABELS['single Offer']).toBe(
      'A single offer, not a price range',
    );
  });

  it('hold the wording of the summary', () => {
    expect(SUMMARY_NOTICES).toEqual({
      'rate-limited':
        'Too many summaries were asked for from your address. Try again in a few minutes.',
      'no-report':
        'No report was cached for this address, so no summary was written. When a report of this address is ready, ask again with the button below.',
    });
    expect(SUMMARY_SOURCE_NOTES).toEqual({
      model:
        'Written by an AI model from the check results, not from the page. It can be wrong: the checks below are the record.',
      fallback:
        'Written by Botside from the check results, without an AI model.',
    });
  });

  it('use no word of the S8 list and no first-person word', () => {
    const firstPerson = /\b(we|our|ours|us|we're|we've|we'll|i|me|my)\b/i;
    for (const [name, value] of allLabels()) {
      for (const word of S8_WORDS) {
        expect(value.toLowerCase(), name).not.toContain(word);
      }
      expect(value, name).not.toMatch(firstPerson);
    }
  });
});

describe('weightNote', () => {
  it.each<[Group, Weight, string]>([
    ['google', 'critical', 'Reported in the Google panel, outside the score.'],
    ['agents', 'low', 'Informational: never scored.'],
    ['read', 'none', 'Informational: never scored.'],
    ['reach', 'critical', 'Counts toward the score (critical weight).'],
    ['read', 'medium', 'Counts toward the score (medium weight).'],
  ])('%s at %s weight', (group, weight, note) => {
    expect(weightNote(group, weight)).toBe(note);
  });
});

describe('waitText', () => {
  it.each([
    [45, '45 seconds'],
    [59, '59 seconds'],
    [1, '1 second'],
    [60, '1 minute'],
    [61, '2 minutes'],
    [420, '7 minutes'],
    [401, '7 minutes'],
  ])('%i seconds read as %s', (seconds, text) => {
    expect(waitText(seconds)).toBe(text);
  });
});

describe('refusalMessage', () => {
  it('says why an address is refused', () => {
    expect(
      refusalMessage({ code: 'invalid-url', reason: 'not a valid URL' }),
    ).toBe('That is not an address Botside can fetch (not a valid URL).');
    expect(
      refusalMessage({
        code: 'blocked-url',
        reason: 'only the default port is allowed',
      }),
    ).toBe(
      'Botside only fetches public http and https addresses on their default ports (only the default port is allowed).',
    );
    expect(refusalMessage({ code: 'self-scan', reason: 'own-pages' })).toBe(
      'Botside does not audit its own report pages or API.',
    );
    expect(refusalMessage({ code: 'self-scan', reason: 'own-bot' })).toBe(
      'A request from BotsideBot cannot start an audit.',
    );
  });

  it('says how long to wait when a limit is reached', () => {
    expect(
      refusalMessage({
        code: 'rate-limited',
        scope: 'client',
        retryAfterSeconds: 61,
      }),
    ).toBe('Too many scans from your address. Try again in about 2 minutes.');
    expect(
      refusalMessage({
        code: 'rate-limited',
        scope: 'site',
        retryAfterSeconds: 30,
      }),
    ).toBe(
      `This site has been scanned several times in the last ${POLICY.windowMinutes} minutes. Try again in about 30 seconds.`,
    );
    expect(refusalMessage({ code: 'busy', retryAfterSeconds: 5 })).toBe(
      'Botside is running as many scans as it can. Try again in a few seconds.',
    );
    expect(refusalMessage({ code: 'internal' })).toBe(
      'The scan could not be completed.',
    );
  });
});

describe('formatScannedAt', () => {
  it('prints a time in UTC to the minute', () => {
    expect(formatScannedAt('2026-12-06T10:00:00.000Z')).toBe(
      '2026-12-06 10:00 UTC',
    );
    expect(formatScannedAt('2026-12-06T23:59:59.999+02:00')).toBe(
      '2026-12-06 21:59 UTC',
    );
  });

  it('says so for a string that is not a date', () => {
    expect(formatScannedAt('yesterday')).toBe('an unknown time');
    expect(formatScannedAt('')).toBe('an unknown time');
  });
});

describe('formatBytes', () => {
  it.each([
    [0, '0 B'],
    [512, '512 B'],
    [62_669, '61.2 KB'],
    [1024 * 1024 * 2, '2.0 MB'],
    [1024 * 1024 - 1, '1.0 MB'],
  ])('%i bytes read as %s', (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });
});

describe('formatMs', () => {
  it.each([
    [12, '12 ms'],
    [999, '999 ms'],
    [1500, '1.5 s'],
  ])('%i ms reads as %s', (ms, text) => {
    expect(formatMs(ms)).toBe(text);
  });
});

describe('anchorFor', () => {
  it('turns an id into a fragment', () => {
    expect(anchorFor('check', 'reach.fetch')).toBe('check-reach-fetch');
    expect(anchorFor('fix', 'product-jsonld')).toBe('fix-product-jsonld');
  });
});

describe('propertyLabel', () => {
  it('reads the label of a known property', () => {
    expect(propertyLabel('offers.price')).toBe('Price above zero');
    expect(propertyLabel('identifier')).toBe('GTIN, MPN or SKU');
  });

  it('gives back a name the table does not hold, even one Object.prototype has', () => {
    expect(propertyLabel('__proto__')).toBe('__proto__');
    expect(propertyLabel('toString')).toBe('toString');
    expect(propertyLabel('color')).toBe('color');
  });

  it('cuts a long unknown name to 60 characters', () => {
    const label = propertyLabel(HOSTILE);
    expect(label.length).toBeLessThanOrEqual(60);
    expect(label.endsWith('…')).toBe(true);
    expect(HOSTILE.startsWith(label.slice(0, -1))).toBe(true);
  });
});
