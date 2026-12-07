import type { ReactElement } from 'react';
import { TOKENS } from '@/lib/design/tokens';

const LINES = [
  '> GET /your-page',
  '> user-agent: BotsideBot/1.0',
  '> 200 text/html, no JavaScript run',
  '> what did the bot receive?',
];

/**
 * The share image, 1200 by 630: the paper side with the wordmark and the line, the bot side
 * with what a crawler's request looks like. Inline styles only, for `ImageResponse`; colours
 * come from the tokens, fonts are the two `woff` files `app/opengraph-image.tsx` loads.
 */
export function ShareCard(): ReactElement {
  return (
    <div
      style={{
        width: 1200,
        height: 630,
        display: 'flex',
        background: TOKENS.paper,
      }}
    >
      <div
        style={{
          width: 560,
          height: 630,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: 64,
          background: TOKENS.paper,
          color: TOKENS.ink,
          fontFamily: 'Bricolage Grotesque',
          borderRight: `6px solid ${TOKENS.ink}`,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            fontSize: 44,
            fontWeight: 700,
            letterSpacing: -1,
          }}
        >
          <div
            style={{
              width: 22,
              height: 22,
              marginRight: 16,
              background: TOKENS.signal,
              border: `3px solid ${TOKENS.ink}`,
            }}
          />
          Botside
        </div>
        <div
          style={{
            display: 'flex',
            fontSize: 72,
            fontWeight: 700,
            lineHeight: 1.02,
            letterSpacing: -2,
          }}
        >
          See your site from the bot side.
        </div>
      </div>
      <div
        style={{
          width: 640,
          height: 630,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          padding: 56,
          background: TOKENS.bot,
          color: TOKENS['bot-fg'],
          fontFamily: 'JetBrains Mono',
          fontSize: 25,
          fontWeight: 500,
        }}
      >
        {LINES.map((line, index) => (
          <div
            key={line}
            style={{
              display: 'flex',
              marginTop: index === 0 ? 0 : 22,
              color:
                index === LINES.length - 1 ? TOKENS.signal : TOKENS['bot-fg'],
            }}
          >
            {line}
          </div>
        ))}
      </div>
    </div>
  );
}
