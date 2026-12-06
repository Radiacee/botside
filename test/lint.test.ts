import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

// Spec §11: no `dangerouslySetInnerHTML` outside the code-block component, enforced by lint.
describe('the lint config', () => {
  it('forbids dangerouslySetInnerHTML', async () => {
    const [result] = await new ESLint().lintText(
      'export const Probe = () => <div dangerouslySetInnerHTML={{ __html: "<b>x</b>" }} />;\n',
      { filePath: 'app/lint-probe.tsx' },
    );
    expect(result.messages).toContainEqual(
      expect.objectContaining({ ruleId: 'react/no-danger', severity: 2 }),
    );
  }, 30_000);
});
