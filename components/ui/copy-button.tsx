'use client';

import { useEffect, useRef, useState, type ReactElement } from 'react';

type CopyState = 'idle' | 'copied' | 'failed';

const MESSAGES: Readonly<Record<CopyState, string>> = {
  idle: '',
  copied: 'Copied',
  failed: 'Copy failed',
};

/**
 * Copies `text`, or the text of the same-origin URL `from`, to the clipboard, and says so
 * for two seconds. Hidden when scripting is off (app/globals.css).
 */
export function CopyButton(props: {
  label: string;
  text?: string;
  from?: string;
}): ReactElement {
  const [state, setState] = useState<CopyState>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  function show(next: CopyState): void {
    setState(next);
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), 2000);
  }

  async function copy(): Promise<void> {
    try {
      if (props.from !== undefined) {
        await copyFrom(props.from);
      } else if (props.text !== undefined) {
        await navigator.clipboard.writeText(props.text);
      } else {
        throw new Error('Nothing to copy.');
      }
      show('copied');
    } catch {
      show('failed');
    }
  }

  return (
    <span data-ui="copy">
      <button type="button" aria-label={props.label} onClick={copy}>
        Copy
      </button>
      <span role="status">{MESSAGES[state]}</span>
    </span>
  );
}

// The response text of a same-origin URL, copied as part of the click where the browser
// can (a ClipboardItem that holds the promise of the text), else after the fetch.
async function copyFrom(from: string): Promise<void> {
  const url = new URL(from, window.location.href);
  if (url.origin !== window.location.origin) {
    throw new Error('Only same-origin text can be copied.');
  }
  const text = fetch(url, { credentials: 'same-origin' }).then(
    async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.text();
    },
  );
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
    try {
      const blob = text.then(
        (value) => new Blob([value], { type: 'text/plain' }),
      );
      await navigator.clipboard.write([
        new ClipboardItem({ 'text/plain': blob }),
      ]);
      return;
    } catch {
      // Fall through to writeText once the text is there.
    }
  }
  await navigator.clipboard.writeText(await text);
}
