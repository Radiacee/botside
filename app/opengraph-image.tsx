import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { ShareCard } from '@/components/og/share-card';

// One share image for every page, generated at build time (fact V10: ImageResponse reads
// woff, not the woff2 files the site uses).
export const alt = 'Botside: see your site from the bot side';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const bricolage = await readFile(
  join(process.cwd(), 'app/fonts/og/bricolage-grotesque-latin-700-normal.woff'),
);
const jetBrainsMono = await readFile(
  join(process.cwd(), 'app/fonts/og/jetbrains-mono-latin-500-normal.woff'),
);

export default function Image(): ImageResponse {
  return new ImageResponse(<ShareCard />, {
    ...size,
    fonts: [
      {
        name: 'Bricolage Grotesque',
        data: bricolage,
        style: 'normal',
        weight: 700,
      },
      {
        name: 'JetBrains Mono',
        data: jetBrainsMono,
        style: 'normal',
        weight: 500,
      },
    ],
  });
}
