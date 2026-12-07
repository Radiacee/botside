import { describe, expect, it } from 'vitest';
import { AUTHOR } from '@/lib/config';
import { renderHtml } from '@/test/helpers/render';
import AboutPage from './page';

describe('AboutPage', () => {
  it('describes the author with the one line of the configuration, and links the hire address once', () => {
    const $ = renderHtml(<AboutPage />);
    expect($.root().text().replace(/\s+/g, ' ')).toContain(
      `Botside is built by ${AUTHOR.name}, ${AUTHOR.bio}.`,
    );
    expect($(`a[href="${AUTHOR.hireUrl}"]`)).toHaveLength(1);
  });
});
