import type { MetadataRoute } from 'next';
import { cacheLife } from 'next/cache';
import { sitemapEntries } from '@/lib/site-files';
import { siteUrl } from '@/lib/site';

/** Every indexable page, dated by the build: prerendered through 'use cache' (fact V12). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  'use cache';
  cacheLife('max');
  return sitemapEntries(siteUrl(), new Date());
}
