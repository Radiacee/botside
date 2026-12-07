import type { MetadataRoute } from 'next';
import { robotsFile } from '@/lib/site-files';
import { siteUrl } from '@/lib/site';

/** Botside's own robots.txt (see `robotsFile`). */
export default function robots(): MetadataRoute.Robots {
  return robotsFile(siteUrl());
}
