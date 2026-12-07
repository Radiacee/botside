import { describe, expect, it } from 'vitest';
import { HOSTILE, HOSTILE_MARKERS } from '@/test/helpers/fix-context';
import { toolError, toolResult, toolText } from './text';

describe('toolText', () => {
  it('writes the hostile string without a marker, and gives it back', () => {
    const text = toolText(HOSTILE);
    for (const marker of HOSTILE_MARKERS) expect(text).not.toContain(marker);
    expect(JSON.parse(text)).toBe(HOSTILE);
  });

  it('writes a closing tag and U+2028 as escapes, on one line', () => {
    const value = { untrusted: { summary: 'a</untrusted>b c' } };
    const text = toolText(value);
    expect(text).not.toContain('</untrusted>');
    expect(text).not.toContain(' ');
    expect(text).not.toMatch(/[\r\n]/);
    expect(JSON.parse(text)).toEqual(value);
  });
});

describe('toolResult', () => {
  it('gives the value as structured content and as one text block', () => {
    const value = { a: 1, b: ['<x>'] };
    const result = toolResult(value);
    expect(result.structuredContent).toBe(value);
    expect(result.content).toEqual([{ type: 'text', text: toolText(value) }]);
    expect(result).not.toHaveProperty('isError');
  });
});

describe('toolError', () => {
  it('answers an error with a code, a message and the seconds to wait', () => {
    const result = toolError('busy', 'x', 5);
    expect(Object.keys(result).toSorted()).toEqual(['content', 'isError']);
    expect(result.isError).toBe(true);
    expect(result.content).toHaveLength(1);
    expect(result.content[0].type).toBe('text');
    expect(JSON.parse(result.content[0].text)).toEqual({
      error: { code: 'busy', message: 'x', retryAfterSeconds: 5 },
    });
  });

  it('gives null seconds without a third argument', () => {
    expect(JSON.parse(toolError('internal', 'y').content[0].text)).toEqual({
      error: { code: 'internal', message: 'y', retryAfterSeconds: null },
    });
  });
});
