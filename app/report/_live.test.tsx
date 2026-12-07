import { notFound } from 'next/navigation';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SUMMARY_NOTICES } from '@/lib/report/labels';
import { readReportParams } from '@/lib/report/params';
import * as view from '@/lib/report/view';
import { renderHtml } from '@/test/helpers/render';
import { makeReport } from '@/test/helpers/report';
import { CachedReport } from './_live';

/** A report that no view can be built from (as in `buildReportView`'s own test). */
function brokenReport() {
  const report = makeReport();
  (report as { detection: unknown }).detection = undefined;
  return report;
}

describe('CachedReport', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows a refusal in place of a report whose view cannot be built', async () => {
    const report = brokenReport();
    const $ = renderHtml(
      await CachedReport({
        report,
        params: readReportParams({ url: report.url }),
        rescanWaitSeconds: null,
      }),
    );
    expect($('[data-ui="refusal"]').attr('data-code')).toBe('internal');
    expect($('[data-part="message"]').text()).toBe(
      'Botside could not show the report on this address.',
    );
    expect($('[data-ui="url-form"] input[name="url"]').attr('value')).toBe(
      report.url,
    );
    expect($('[data-ui="report"]')).toHaveLength(0);
    // buildReportView logged both failures; CachedReport adds no line of its own.
    expect(console.error).toHaveBeenCalledTimes(2);
  });

  it('passes on a signal of Next.js rather than showing a refusal', async () => {
    let signal: unknown;
    try {
      notFound();
    } catch (error) {
      signal = error;
    }
    vi.spyOn(view, 'buildReportView').mockRejectedValueOnce(signal);
    const report = makeReport();
    await expect(
      CachedReport({
        report,
        params: readReportParams({ url: report.url }),
        rescanWaitSeconds: null,
      }),
    ).rejects.toBe(signal);
  });

  describe('the summary section', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    async function cached(raw: Record<string, string> = {}) {
      const report = makeReport();
      return renderHtml(
        await CachedReport({
          report,
          params: readReportParams({ url: report.url, ...raw }),
          rescanWaitSeconds: null,
        }),
      );
    }

    it('offers a summary when it is on', { timeout: 30_000 }, async () => {
      vi.stubEnv('BOTSIDE_AI_SUMMARY', '1');
      vi.stubEnv('BOTSIDE_AI_MODEL', 'none');
      const $ = await cached();
      expect($('[data-ui="summary"][data-state="offer"]')).toHaveLength(1);
    });

    it(
      'shows the notice it is sent back with',
      { timeout: 30_000 },
      async () => {
        vi.stubEnv('BOTSIDE_AI_SUMMARY', '1');
        vi.stubEnv('BOTSIDE_AI_MODEL', 'none');
        const $ = await cached({ summary: 'rate-limited' });
        const section = $('[data-ui="summary"]');
        expect(section.attr('data-state')).toBe('refused');
        expect(section.text()).toContain(SUMMARY_NOTICES['rate-limited']);
      },
    );

    it(
      'shows no summary section when it is off',
      { timeout: 30_000 },
      async () => {
        vi.stubEnv('BOTSIDE_AI_SUMMARY', '');
        const $ = await cached();
        expect($('[data-ui="report"]')).toHaveLength(1);
        expect($('[data-ui="summary"]')).toHaveLength(0);
      },
    );
  });
});
