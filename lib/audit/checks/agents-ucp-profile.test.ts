import { describe, expect, it } from 'vitest';
import type { Platform } from '@/lib/ids';
import type { UcpFacts } from '@/lib/types';
import {
  failFetch,
  makeSnapshot,
  type DeepPartial,
} from '@/test/helpers/snapshot';
import { check } from './agents-ucp-profile';

const PROFILE: UcpFacts = {
  state: 'present',
  valid: true,
  version: '2026-08-25',
  capabilities: [
    'dev.ucp.shopping.checkout',
    'dev.ucp.shopping.catalog.search',
  ],
  transports: ['mcp'],
};
const ABSENT: UcpFacts = {
  state: 'absent',
  valid: false,
  version: null,
  capabilities: [],
  transports: [],
};
const INVALID: UcpFacts = { ...ABSENT, state: 'present' };

// A store on `platform` whose UCP probe found `ucp`.
function store(ucp: UcpFacts, platform: Platform = 'html') {
  return makeSnapshot({
    siteType: 'store',
    detection: { platform },
    ucp,
  });
}

describe('agents.ucp-profile', () => {
  it('is unknown when the input page could not be read', () => {
    const s = makeSnapshot({
      siteType: 'store',
      page: { result: failFetch('timeout') },
      ucp: PROFILE,
    });
    expect(check.run(s)).toEqual({
      status: 'unknown',
      summary:
        'The page could not be read, so Botside could not tell whether a UCP profile applies to this site.',
    });
  });

  it('does not apply to a site that is not a store', () => {
    const s = makeSnapshot({ siteType: 'site', ucp: PROFILE });
    expect(check.run(s)).toEqual({
      status: 'na',
      summary:
        'This looks like a content site rather than a store, so a checkout profile for AI agents does not apply.',
    });
  });

  it('is unknown when the profile could not be checked', () => {
    expect(check.run(store({ ...ABSENT, state: 'unknown' }))).toEqual({
      status: 'unknown',
      summary:
        'Botside could not check /.well-known/ucp, because the request did not get a usable answer.',
    });
  });

  it('lists the capabilities of a valid profile in plain language', () => {
    expect(check.run(store(PROFILE))).toEqual({
      status: 'info',
      summary:
        'This store publishes a UCP profile (version 2026-08-25), which lists 2 capabilities for AI agents.',
      details: [
        { label: 'Capabilities', value: 'Checkout and Product search' },
      ],
    });
  });

  it('marks a valid profile as handled by Shopify', () => {
    expect(check.run(store(PROFILE, 'shopify'))).toEqual({
      status: 'info',
      summary:
        "Shopify publishes this store's UCP profile (version 2026-08-25), which lists 2 capabilities for AI agents.",
      details: [
        { label: 'Capabilities', value: 'Checkout and Product search' },
      ],
      handledByPlatform: true,
    });
  });

  it('shows capability names it does not know as given, without the dev.ucp. prefix', () => {
    const capabilities = [
      'dev.ucp.shopping.order',
      'dev.ucp.shopping.loyalty',
      'com.example.gift_wrap',
      'constructor',
      '__proto__',
    ];
    const result = check.run(store({ ...PROFILE, capabilities }));
    expect(result.summary).toContain('which lists 5 capabilities');
    expect(result.details).toEqual([
      {
        label: 'Capabilities',
        value:
          'Orders, shopping.loyalty, com.example.gift_wrap, constructor and __proto__',
      },
    ]);
  });

  it('bounds the capabilities it lists and the length of each', () => {
    const capabilities = Array.from(
      { length: 20 },
      (_, i) => `com.example.${'x'.repeat(200)}${i}`,
    );
    const result = check.run(store({ ...PROFILE, capabilities }));
    const value = result.details?.[0].value ?? '';
    expect(value).toMatch(/ and 12 more$/);
    expect(value.length).toBeLessThan(800);
  });

  it('says so when a valid profile lists no capabilities', () => {
    expect(check.run(store({ ...PROFILE, capabilities: [] }))).toEqual({
      status: 'info',
      summary:
        'This store publishes a UCP profile (version 2026-08-25), which lists no capabilities.',
    });
  });

  it('says "one capability" when the profile lists one', () => {
    const result = check.run(
      store({ ...PROFILE, capabilities: ['dev.ucp.shopping.checkout'] }),
    );
    expect(result.summary).toContain(
      'which lists one capability for AI agents',
    );
  });

  it('is info when there is no profile', () => {
    expect(check.run(store(ABSENT))).toEqual({
      status: 'info',
      summary:
        'No UCP profile was found at /.well-known/ucp; the protocol, which lets AI agents check out on a store, is new and optional.',
    });
  });

  it('is info when the profile is not valid', () => {
    expect(check.run(store(INVALID))).toEqual({
      status: 'info',
      summary:
        'The file at /.well-known/ucp is not a valid UCP profile; AI agents that look for one cannot read it.',
    });
  });

  it.each<[string, DeepPartial<UcpFacts>, string]>([
    ['missing', ABSENT, 'No UCP profile was found at /.well-known/ucp'],
    [
      'not valid',
      INVALID,
      'The file at /.well-known/ucp is not a valid UCP profile',
    ],
  ])(
    'notes on Shopify that the platform normally serves a profile that is %s',
    (_, ucp, start) => {
      const result = check.run(
        makeSnapshot({
          siteType: 'store',
          detection: { platform: 'shopify' },
          ucp,
        }),
      );
      expect(result).toEqual({
        status: 'info',
        summary: `${start}; Shopify normally serves this profile itself, but it may be off for password-protected or headless stores.`,
      });
    },
  );

  it('never offers a fix', () => {
    for (const ucp of [PROFILE, ABSENT, INVALID]) {
      expect(check.run(store(ucp)).fixIds).toBeUndefined();
    }
  });
});
