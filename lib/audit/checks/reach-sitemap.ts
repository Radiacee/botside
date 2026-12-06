import type { CheckDefinition, Snapshot } from '../../types';
import { listedSitemap } from '../collect';
import { countText, fetchProblem } from '../facts';

export const check: CheckDefinition = {
  id: 'reach.sitemap',
  group: 'reach',
  title: 'Sitemap is discoverable',
  evidence: {
    level: 'strong',
    scope: 'Helps crawlers find and refresh pages',
    sourceIds: ['sitemaps-protocol'],
  },
  weight: 'medium',
  fixIds: ['sitemap'],
  run: (s) => {
    const { sitemap } = s;
    const record = s.records.sitemap;
    const at = record === undefined ? '' : ` at ${record.url}`;
    if (sitemap === null) {
      return {
        status: 'unknown',
        summary:
          record === undefined
            ? 'Botside could not tell whether this site has a sitemap.'
            : `Botside could not check the sitemap${at} because ${fetchProblem(s, record.result)}.`,
      };
    }
    // A sitemap cut off at the size limit was counted up to the cut.
    const atLeast =
      record?.result.ok === true && record.result.truncated ? 'at least ' : '';
    if (sitemap.kind === 'index' && sitemap.childCount > 0) {
      return {
        status: 'pass',
        summary: `This site's sitemap index${at} lists ${atLeast}${countText(sitemap.childCount, 'sitemap')}${indexDatesNote(sitemap.hasLastmod)}.`,
      };
    }
    if (sitemap.kind === 'urlset' && sitemap.urlCount > 0) {
      return {
        status: 'pass',
        summary: `This site's sitemap${at} lists ${atLeast}${countText(sitemap.urlCount, 'URL')}${lastmodNote(sitemap.hasLastmod)}.`,
      };
    }
    return {
      status: 'warn',
      summary: problemSummary(s, at),
      fixIds: ['sitemap'],
    };
  },
};

function lastmodNote(hasLastmod: boolean): string {
  return hasLastmod
    ? ', with last-modified dates that tell crawlers which pages changed'
    : ', but without last-modified dates, so crawlers cannot tell which pages changed';
}

// An index dates the sitemaps it lists, not their pages, and only the index is fetched, so
// the note stays with those sitemaps.
function indexDatesNote(hasLastmod: boolean): string {
  return hasLastmod
    ? ', with last-modified dates that tell crawlers which of them changed'
    : ', without last-modified dates, so crawlers must open each one to see which of them changed';
}

// Why the sitemap does not help crawlers: it lists nothing, it is not there, or it is not
// a sitemap. Only one sitemap URL is fetched, so the wording stays with that URL.
function problemSummary(s: Snapshot, at: string): string {
  const { sitemap } = s;
  const noHelp = "so it does not help crawlers find the site's pages";
  if (sitemap?.kind === 'urlset') {
    return `This site's sitemap${at} lists no URLs, ${noHelp}.`;
  }
  if (sitemap?.kind === 'index') {
    return `This site's sitemap index${at} lists no sitemaps, ${noHelp}.`;
  }
  const record = s.records.sitemap;
  if (record === undefined) {
    return `This site's sitemap could not be read, ${noHelp}.`;
  }
  const { result, url } = record;
  // A 404 or 410 says that the file is absent; any other answer was not a sitemap.
  if (result.ok && (result.status === 404 || result.status === 410)) {
    // Collection asked for the URL a Sitemap: line gives, normalised, when there is one.
    return listedSitemap(s.robots.file) === url
      ? `robots.txt lists a sitemap at ${url}, but nothing was found there, so crawlers that follow it get no list of the site's pages.`
      : `No sitemap was found at ${url}, so crawlers that look there get no list of the site's pages.`;
  }
  return `The file at ${url} could not be read as a sitemap, ${noHelp}.`;
}
