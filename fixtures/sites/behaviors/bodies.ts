import { gzipSync } from 'node:zlib';

// Byte-exact response bodies for the behaviors site. They are built once, when the site
// module loads, so no binary or multi-megabyte file is committed.

const MIB = 1024 * 1024;
const REPLACEMENT_CHARACTER = String.fromCodePoint(0xfffd);

// Garden observations that fill the field log archive.
const OBSERVATIONS = [
  'feeder A. Two great tits arrived together; the blue tit waited on the hedge until both had gone.',
  'ground tray. A robin chased a dunnock off the tray three times in five minutes, then sang from the fence.',
  'lawn. Starlings probed the grass in a loose line, moving forward together like a search party.',
  'oak. A nuthatch took one sunflower seed at a time and wedged each into the bark before hammering it open.',
  'bird bath. House sparrows bathed in turns of four or five while the rest of the flock waited on the gutter.',
  'feeder B. Goldfinches squabbled over the seed feeder; the dominant bird held two perches with its wings spread.',
];

/** /big: an HTML page of exactly 5 MiB, all ASCII. */
export const bigPage: Buffer = fieldLogOfSize(5 * MIB);

/** /gzip-bomb: 3 MiB of zero bytes, gzipped to about 3 KB. */
export const gzipBomb: Buffer = gzipSync(Buffer.alloc(3 * MIB));

/** /png: a 1×1 PNG. */
export const pixelPng: Buffer = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * /latin1: a windows-1252 page. Only its content-type header names the charset, and it
 * uses characters that windows-1252 places in 0x80–0x9F (€, ’, “, ”, —), where Latin-1
 * has control codes.
 */
export const latin1Page: Buffer = encodeLegacy(
  'windows-1252',
  range(0x00, 0xff).map((byte) => [byte]),
  `<!doctype html>
<html lang="en">
<head>
<title>Café notes | Behaviors</title>
<link rel="canonical" href="https://behaviors.example/latin1">
</head>
<body>
<main>
<h1>Café notes</h1>
<p>The window seat at the café on the square is the best hide in town. House sparrows work the terrace tables from opening time, and a pied wagtail patrols the cobbles for crumbs — always the same bird, judging by its scruffy tail.</p>
<p>A café crème costs €3.20, which buys an hour of watching. The waiter’s verdict: “they know the lunch rush better than we do.”</p>
</main>
</body>
</html>
`,
);

/** /sjis: a Shift_JIS page whose only charset declaration is its <meta charset>. */
export const sjisPage: Buffer = encodeLegacy(
  'shift_jis',
  shiftJisSequences(),
  `<!doctype html>
<html lang="ja">
<head>
<meta charset="Shift_JIS">
<title>冬の餌台メモ | Behaviors</title>
<link rel="canonical" href="https://behaviors.example/sjis">
</head>
<body>
<main>
<h1>冬の餌台メモ</h1>
<p>朝七時、餌台にシジュウカラが二羽、続いてヤマガラが一羽やって来ました。ヤマガラはひまわりの種をくわえると、すぐ近くの枝へ運んで殻を割ります。</p>
<p>スズメの群れは十羽ほど。地面に落ちた種を拾っていましたが、ヒヨドリが来ると一斉に生け垣へ逃げ込みました。</p>
</main>
</body>
</html>
`,
);

/**
 * Encodes `text` in an encoding Node can decode but not encode, by inverting
 * `TextDecoder(label)` over the byte sequences the encoding defines. Throws on a
 * character the encoding lacks, so a body is never served with a wrong byte.
 */
function encodeLegacy(
  label: string,
  sequences: number[][],
  text: string,
): Buffer {
  const decoder = new TextDecoder(label);
  const table = new Map<string, number[]>();
  for (const bytes of sequences) {
    const char = decoder.decode(Uint8Array.from(bytes));
    if (
      char.length === 1 &&
      char !== REPLACEMENT_CHARACTER &&
      !table.has(char)
    ) {
      table.set(char, bytes);
    }
  }
  const bytes = Array.from(text).flatMap((char) => {
    const encoded = table.get(char);
    if (!encoded) throw new Error(`${label} cannot encode ${char}`);
    return encoded;
  });
  return Buffer.from(bytes);
}

/** Shift_JIS: one-byte ASCII and half-width katakana, then every lead and trail byte pair. */
function shiftJisSequences(): number[][] {
  const single = [...range(0x00, 0x80), ...range(0xa1, 0xdf)];
  const leads = [...range(0x81, 0x9f), ...range(0xe0, 0xfc)];
  const trails = [...range(0x40, 0x7e), ...range(0x80, 0xfc)];
  return [
    ...single.map((byte) => [byte]),
    ...leads.flatMap((lead) => trails.map((trail) => [lead, trail])),
  ];
}

function range(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

/** An HTML field log of exactly `size` bytes: entries until the next would not fit, then padding. */
function fieldLogOfSize(size: number): Buffer {
  const head = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Field log archive | Behaviors</title>
<link rel="canonical" href="https://behaviors.example/big">
</head>
<body>
<main>
<h1>Field log archive</h1>
`;
  const tail = '</main>\n</body>\n</html>\n';
  const parts = [head];
  let length = head.length + tail.length;
  for (let entry = 1; ; entry++) {
    const minute = String(entry % 60).padStart(2, '0');
    const observation = OBSERVATIONS[entry % OBSERVATIONS.length];
    const line = `<p>Entry ${entry}, 07:${minute}, ${observation}</p>\n`;
    if (length + line.length > size) break;
    parts.push(line);
    length += line.length;
  }
  parts.push(' '.repeat(size - length), tail);
  return Buffer.from(parts.join(''), 'latin1');
}
