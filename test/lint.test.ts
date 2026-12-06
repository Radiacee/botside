import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const PROBE =
  'export const Probe = () => <div dangerouslySetInnerHTML={{ __html: "<b>x</b>" }} />;\n';

/** Whether the lint config reports `react/no-danger`, as an error, for the probe at `filePath`. */
async function forbidsDangerAt(filePath: string): Promise<boolean> {
  const [result] = await new ESLint().lintText(PROBE, { filePath });
  return result.messages.some(
    (message) => message.ruleId === 'react/no-danger' && message.severity === 2,
  );
}

// Spec §11 and rule U2: no `dangerouslySetInnerHTML` outside the code-block component,
// enforced by lint.
describe('the lint config', () => {
  it('forbids dangerouslySetInnerHTML', async () => {
    const [result] = await new ESLint().lintText(PROBE, {
      filePath: 'app/lint-probe.tsx',
    });
    expect(result.messages).toContainEqual(
      expect.objectContaining({ ruleId: 'react/no-danger', severity: 2 }),
    );
  }, 30_000);

  it('forbids it in every file but the code-block component', async () => {
    for (const filePath of [
      'components/report/x.tsx',
      'components/ui/snippet.tsx',
      'app/report/page.tsx',
    ]) {
      expect(await forbidsDangerAt(filePath)).toBe(true);
    }
    expect(await forbidsDangerAt('components/ui/code-block.tsx')).toBe(false);
  }, 30_000);
});
