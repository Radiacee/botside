import { describe, expect, it } from 'vitest';
import type { FetchOk, FetchResult, UcpFacts } from '@/lib/types';
import { failFetch, okFetch } from '@/test/helpers/snapshot';
import { ucpFromFetch } from './ucp';

const UCP_URL = 'https://shop.example/.well-known/ucp';
const PROFILE =
  '{"ucp":{"version":"2026-08-25","services":{"dev.ucp.shopping":[{"version":"2026-08-25","transport":"mcp","endpoint":"https://s.example/api/ucp/mcp"}]},"capabilities":{"dev.ucp.shopping.checkout":[{"version":"2026-08-25"}],"dev.ucp.shopping.catalog.search":[{"version":"2026-08-25"}]}}}';
const HTML =
  '<!doctype html>\n<html lang="en"><head><title>Shop</title></head><body><p>Hello</p></body></html>';

/** A 200 `application/json` response, unless `init` says otherwise. */
function jsonFetch(body: string, init?: Partial<FetchOk>): FetchOk {
  return okFetch(UCP_URL, body, {
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

function readProfile(profile: unknown): UcpFacts {
  return ucpFromFetch(jsonFetch(JSON.stringify(profile)));
}

const NO_PROFILE = {
  valid: false,
  version: null,
  capabilities: [],
  transports: [],
};

describe('ucpFromFetch', () => {
  it('reads the version, capabilities and transports of a profile', () => {
    expect(ucpFromFetch(jsonFetch(PROFILE))).toEqual({
      state: 'present',
      valid: true,
      version: '2026-08-25',
      capabilities: [
        'dev.ucp.shopping.checkout',
        'dev.ucp.shopping.catalog.search',
      ],
      transports: ['mcp'],
    });
  });

  it('lists each transport once, in order of first use', () => {
    const services = {
      'dev.ucp.shopping': [
        { transport: 'rest', endpoint: 'https://s.example/api/ucp' },
        { transport: 'mcp', endpoint: 'https://s.example/api/ucp/mcp' },
      ],
      'com.example.loyalty': [
        { transport: 'mcp', endpoint: 'https://s.example/loyalty/mcp' },
        { transport: 'a2a', endpoint: 'https://s.example/loyalty/a2a' },
        { endpoint: 'https://s.example/loyalty' },
      ],
    };
    expect(
      readProfile({ ucp: { version: '2026-08-25', services } }).transports,
    ).toEqual(['rest', 'mcp', 'a2a']);
  });

  it('allows keys it does not know', () => {
    const profile = JSON.parse(PROFILE);
    profile.ucp.payment_handlers = { 'com.example.pay': [{ id: 'card' }] };
    profile.signing_keys = [{ kid: 'key-1' }];
    expect(readProfile(profile)).toEqual(ucpFromFetch(jsonFetch(PROFILE)));
  });

  it('reads a profile with only a version', () => {
    expect(readProfile({ ucp: { version: '2026-08-25' } })).toEqual({
      state: 'present',
      valid: true,
      version: '2026-08-25',
      capabilities: [],
      transports: [],
    });
  });

  // Earlier drafts keyed transports by name and listed capabilities in an array.
  it('reads services and capabilities of another shape as none', () => {
    const profile = {
      ucp: {
        version: '2026-01-11',
        services: {
          'dev.ucp.shopping': { rest: { endpoint: 'https://s.example/ucp' } },
        },
        capabilities: [{ name: 'dev.ucp.shopping.checkout' }],
      },
    };
    expect(readProfile(profile)).toEqual({
      state: 'present',
      valid: true,
      version: '2026-01-11',
      capabilities: [],
      transports: [],
    });
  });

  it('skips service entries it cannot read', () => {
    const services = {
      'dev.ucp.shopping': [{ transport: 'rest' }, 'mcp', { transport: 7 }],
      'com.example.loyalty': 'mcp',
    };
    expect(
      readProfile({ ucp: { version: '2026-08-25', services } }).transports,
    ).toEqual(['rest']);
  });

  it.each([
    ['JSON without a ucp object', '{"name":"Shop"}'],
    ['a ucp value that is not an object', '{"ucp":"2026-08-25"}'],
    ['a ucp object without a version', '{"ucp":{"services":{}}}'],
    ['a version that is not a string', '{"ucp":{"version":20260825}}'],
    ['an empty version', '{"ucp":{"version":""}}'],
    ['a JSON array', `[${PROFILE}]`],
    ['text that is not JSON', 'ucp: 2026-08-25'],
  ])('reads %s as present but invalid', (_, body) => {
    expect(ucpFromFetch(jsonFetch(body))).toEqual({
      state: 'present',
      ...NO_PROFILE,
    });
  });

  it('reads a truncated profile as present but invalid', () => {
    expect(
      ucpFromFetch(jsonFetch(PROFILE.slice(0, 80), { truncated: true })),
    ).toEqual({ state: 'present', ...NO_PROFILE });
  });

  it('reads a profile served as text/html', () => {
    expect(ucpFromFetch(okFetch(UCP_URL, PROFILE))).toEqual(
      ucpFromFetch(jsonFetch(PROFILE)),
    );
  });

  it.each<[string, FetchResult]>([
    ['an HTML page', okFetch(UCP_URL, HTML)],
    ['an HTML page served as JSON', jsonFetch(HTML)],
    ['an empty body', jsonFetch('')],
    ['a blank body', jsonFetch(' \n')],
  ])('reads %s as absent', (_, result) => {
    expect(ucpFromFetch(result)).toEqual({ state: 'absent', ...NO_PROFILE });
  });

  it.each([404, 410])('reads a %i as absent', (status) => {
    expect(ucpFromFetch(jsonFetch('Not found', { status }))).toEqual({
      state: 'absent',
      ...NO_PROFILE,
    });
  });

  it.each<[string, FetchResult | null]>([
    ['no fetch', null],
    ['a failed fetch', failFetch('timeout')],
    ['a server error', jsonFetch('Unavailable', { status: 503 })],
    ['a forbidden profile', jsonFetch(PROFILE, { status: 403 })],
  ])('cannot tell from %s', (_, result) => {
    expect(ucpFromFetch(result)).toEqual({ state: 'unknown', ...NO_PROFILE });
  });
});
