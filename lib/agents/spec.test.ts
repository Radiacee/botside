import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { PRODUCT_FACT_LABELS } from '@/lib/audit/facts';
import { LIMITS, WEIGHT_VALUES } from '@/lib/config';
import { BANNED_WORDS } from '@/lib/data/banned-words';
import { POLICY } from '@/lib/data/policy-facts';
import { PLACEHOLDER_ORIGIN } from '@/lib/fixes/escape';
import { CHECK_IDS, FIX_IDS, PLATFORMS } from '@/lib/ids';
import {
  CONFIDENCE_LABELS,
  EFFORT_LABELS,
  EVIDENCE_LABELS,
  FACT_STATE_LABELS,
  ROLE_LABELS,
  STATUS_LABELS,
} from '@/lib/report/labels';
import {
  CONFIDENCES,
  EFFORTS,
  FACT_STATES,
  GENERAL_FIX_NOTE,
  LEVELS,
  MCP_INSTRUCTIONS,
  PRODUCT_FACTS,
  ROLES,
  STATUSES,
  TOOLS,
  TOOL_NAMES,
  UNTRUSTED_NOTICE,
  WEIGHTS,
  auditSiteInput,
} from './spec';

const SCHEMAS = TOOL_NAMES.flatMap((name) => [
  [`${name} input`, TOOLS[name].input] as const,
  [`${name} output`, TOOLS[name].output] as const,
]);

/** Every text of the spec an agent reads: the copy, and the descriptions of the schemas. */
function copy(): [string, string][] {
  const texts: [string, string][] = [
    ['MCP_INSTRUCTIONS', MCP_INSTRUCTIONS],
    ['UNTRUSTED_NOTICE', UNTRUSTED_NOTICE],
    ['GENERAL_FIX_NOTE', GENERAL_FIX_NOTE],
  ];
  for (const name of TOOL_NAMES) {
    texts.push([`${name} title`, TOOLS[name].title]);
    texts.push([`${name} description`, TOOLS[name].description]);
  }
  for (const [what, schema] of SCHEMAS) {
    JSON.stringify(z.toJSONSchema(schema), (key, value: unknown) => {
      if (key === 'description' && typeof value === 'string') {
        texts.push([`${what} schema`, value]);
      }
      return value;
    });
  }
  return texts;
}

describe('TOOLS', () => {
  it('holds the three tools, each under its own name', () => {
    expect(Object.keys(TOOLS)).toEqual([...TOOL_NAMES]);
    for (const name of TOOL_NAMES) expect(TOOLS[name].name).toBe(name);
  });

  it.each(TOOL_NAMES)('%s has a short title and a full description', (name) => {
    const { title, description } = TOOLS[name];
    expect(title.length).toBeGreaterThanOrEqual(3);
    expect(title.length).toBeLessThanOrEqual(40);
    expect(description.length).toBeGreaterThanOrEqual(80);
    expect(description.length).toBeLessThanOrEqual(1_000);
    expect(description.endsWith('.')).toBe(true);
    expect(description).not.toContain('{');
    expect(description).not.toContain('undefined');
  });

  it('marks the two tools that fetch nothing as closed, and audit_site as open', () => {
    expect(TOOLS.list_checks.annotations).toEqual({
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(TOOLS.get_fix_snippet.annotations).toEqual(
      TOOLS.list_checks.annotations,
    );
    expect(TOOLS.audit_site.annotations).toEqual({
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: true,
    });
  });
});

describe('the closed lists', () => {
  it.each([
    ['statuses', STATUSES, Object.keys(STATUS_LABELS)],
    ['evidence levels', LEVELS, Object.keys(EVIDENCE_LABELS)],
    ['weights', WEIGHTS, Object.keys(WEIGHT_VALUES)],
    ['efforts', EFFORTS, Object.keys(EFFORT_LABELS)],
    ['roles', ROLES, Object.keys(ROLE_LABELS)],
    ['fact states', FACT_STATES, Object.keys(FACT_STATE_LABELS)],
    ['product facts', PRODUCT_FACTS, Object.keys(PRODUCT_FACT_LABELS)],
    ['confidences', CONFIDENCES, Object.keys(CONFIDENCE_LABELS)],
  ])('the %s have exactly the members of their union', (_name, list, keys) => {
    expect([...list].toSorted()).toEqual(keys.toSorted());
  });
});

describe('the schemas', () => {
  it('advertise the fix ids and platforms of get_fix_snippet, and no other key', () => {
    const schema = z.toJSONSchema(TOOLS.get_fix_snippet.input) as {
      properties: Record<string, { enum?: unknown[] }>;
      additionalProperties?: unknown;
    };
    expect(schema.properties.fixId.enum).toEqual([...FIX_IDS]);
    expect(schema.properties.platform.enum).toEqual([...PLATFORMS]);
    expect(schema.additionalProperties).toBe(false);
  });

  it.each(SCHEMAS)(
    '%s converts to a JSON schema of an object',
    (_what, schema) => {
      expect(z.toJSONSchema(schema)).toMatchObject({ type: 'object' });
    },
  );

  it('refuses an audit without one URL of a sane length', () => {
    const base = 'https://a.example/';
    const LONG_URL = base + 'a'.repeat(LIMITS.maxUrlLength + 1 - base.length);
    expect(LONG_URL).toHaveLength(LIMITS.maxUrlLength + 1);
    for (const input of [
      {},
      { url: '' },
      { url: LONG_URL },
      { url: 'https://a.example/', more: 1 },
    ]) {
      expect(
        auditSiteInput.safeParse(input).success,
        JSON.stringify(input).slice(0, 40),
      ).toBe(false);
    }
    expect(
      auditSiteInput.safeParse({ url: 'https://a.example/' }).success,
    ).toBe(true);
  });
});

describe('the copy', () => {
  it('states the numbers of POLICY', () => {
    expect(MCP_INSTRUCTIONS).toContain(`${String(POLICY.cacheHours)} hours`);
    const audit = TOOLS.audit_site.description;
    expect(audit).toContain(`at most ${String(POLICY.maxRequests)} fetches`);
    expect(audit).toContain(`${String(POLICY.cacheHours)} hours`);
    expect(audit).toContain(
      `${String(POLICY.scansPerClient)} per caller address`,
    );
    expect(audit).toContain(`${String(POLICY.scansPerSite)} per site`);
    expect(audit).toContain(`${String(POLICY.windowMinutes)}-minute window`);
    expect(TOOLS.list_checks.description).toContain(
      `Lists the ${String(CHECK_IDS.length)} checks`,
    );
    expect(TOOLS.get_fix_snippet.description).toContain(PLACEHOLDER_ORIGIN);
    expect(GENERAL_FIX_NOTE).toContain(PLACEHOLDER_ORIGIN);
  });

  it('marks scanned text as data where it can appear', () => {
    expect(UNTRUSTED_NOTICE).toContain('"untrusted"');
    expect(TOOLS.audit_site.description).toContain('"untrusted"');
    expect(MCP_INSTRUCTIONS).toContain('"untrusted"');
    for (const name of TOOL_NAMES) expect(MCP_INSTRUCTIONS).toContain(name);
  });

  it('uses no word of the S8 list and no first-person word', () => {
    const firstPerson = /\b(we|our|ours|us|we're|we've|we'll|i|me|my)\b/i;
    for (const [what, text] of copy()) {
      for (const word of BANNED_WORDS) {
        expect(text.toLowerCase(), what).not.toContain(word);
      }
      expect(text, what).not.toMatch(firstPerson);
    }
  });
});
