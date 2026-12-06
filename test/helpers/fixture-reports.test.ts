import { describe, expect, it } from 'vitest';
import { useFixtureReports } from './fixture-reports';

const { fetch, auditOf, reportOf } = useFixtureReports(['closed']);

// Called while the file is collected, before beforeAll has started the server.
const early = fetch('https://closed-door.example/');
early.catch(() => {}); // asserted below; keeps the rejection from counting as unhandled

describe('useFixtureReports', () => {
  it('rejects a fetch made before the server starts, without throwing', async () => {
    await expect(early).rejects.toThrow(/has not started/);
  });

  it('fetches through the fixture server once it has started', async () => {
    const result = await fetch('https://closed-door.example/robots.txt');
    expect(result.ok).toBe(true);
  });

  it('runs each audit once and gives its report', async () => {
    expect(auditOf('closed')).toBe(auditOf('closed'));
    const report = await reportOf('closed');
    expect(report.host).toBe('closed-door.example');
  });

  it('refuses a slug the manifest does not have', () => {
    expect(() => auditOf('nowhere')).toThrow('Unknown fixture site: nowhere');
  });
});
