import { describe, expect, it } from 'vitest';
import {
  APP_ORIGIN,
  APP_PORT,
  CONTROL_PORT,
  FIXTURE_SITES,
  hostMap,
  PORT_OFFSET,
  portOffset,
} from './manifest';

describe('portOffset', () => {
  it('is 0 when the variable is unset or empty', () => {
    expect(portOffset(undefined)).toBe(0);
    expect(portOffset('')).toBe(0);
  });

  it('takes the offsets it allows as given', () => {
    for (const value of [200, 400, 600, 800]) {
      expect(portOffset(String(value))).toBe(value);
    }
  });

  it('throws an error that names the variable for anything else', () => {
    for (const value of ['7', 'abc', '1000']) {
      expect(() => portOffset(value)).toThrow(/BOTSIDE_PORT_OFFSET/);
    }
  });
});

describe('the ports', () => {
  // The test runner does not set BOTSIDE_PORT_OFFSET, so these are the unshifted ports.
  it('are the manifest literals when no offset is set', () => {
    expect(PORT_OFFSET).toBe(0);
    expect(FIXTURE_SITES.find((site) => site.slug === 'tidewater')?.port).toBe(
      4101,
    );
    expect(CONTROL_PORT).toBe(4199);
    expect(APP_PORT).toBe(3100);
    expect(APP_ORIGIN).toBe('http://127.0.0.1:3100');
    expect(hostMap()['https://tidewater.example']).toBe(
      'http://127.0.0.1:4101',
    );
  });
});
