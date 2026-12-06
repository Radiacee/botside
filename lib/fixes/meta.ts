import type { FixId } from '../ids';
import type { Fix } from '../types';

/**
 * Each fix's title, effort, role and why: the plan's "Fix metadata" table, verbatim. They are
 * constants, the same for every context, and no generator changes them.
 */
export const FIX_META: Readonly<
  Record<FixId, Pick<Fix, 'title' | 'effort' | 'role' | 'why'>>
> = {
  'robots-ai-rules': {
    title: 'Let AI search crawlers through robots.txt',
    effort: 'minutes',
    role: 'developer',
    why: 'Crawlers that follow the robots standard do not read pages that robots.txt disallows for them. Removing those rules lets AI search crawlers and assistants fetch your pages; whether they then use them is not something robots.txt decides. Opting out of AI training stays your call.',
  },
  'robots-unblock-policies': {
    title: 'Let crawlers read your shipping and returns policies',
    effort: 'minutes',
    role: 'developer',
    why: 'Your product page links to policy pages that robots.txt blocks for every crawler, so crawlers that follow robots.txt cannot read your shipping and returns terms there.',
  },
  'product-jsonld': {
    title: 'Complete the product structured data',
    effort: 'hour',
    role: 'developer',
    why: 'Google requires a name, an image and a single offer with a price and currency for merchant listings, and recommends identifiers, ratings, shipping and return details. This is a Google eligibility rule: a controlled study found no measurable effect of schema markup on AI citations.',
  },
  'organization-jsonld': {
    title: 'Describe the business in structured data',
    effort: 'minutes',
    role: 'developer',
    why: 'Organization data gives search engines the name and web address of the business. It is cheap to add, and no effect on AI citations has been measured.',
  },
  'meta-open-graph': {
    title: 'Add the title, description and Open Graph tags',
    effort: 'minutes',
    role: 'developer',
    why: 'Crawlers and link previews take the title, description and preview image of a page from the head of its HTML.',
  },
  'reviews-server-rendered': {
    title: 'Put the rating in the HTML',
    effort: 'hour',
    role: 'developer',
    why: 'A review widget that loads in the browser is invisible to crawlers that do not run JavaScript. A rating that the server prints is text they can read.',
  },
  'next-metadata-in-head': {
    title: 'Serve metadata in the head to AI crawlers',
    effort: 'minutes',
    role: 'developer',
    why: 'Next.js streams metadata into the body for user agents that are not on its HTML-limited bots list, and crawlers that do not run JavaScript look for metadata in the head.',
  },
  'agents-files': {
    title: 'Publish llms.txt or agents.md (optional)',
    effort: 'minutes',
    role: 'developer',
    why: 'Optional. These files describe a site to AI agents, but studies found that most llms.txt files are never fetched by AI crawlers and found no link to AI citations.',
  },
  'noindex-removal': {
    title: 'Remove the noindex rule',
    effort: 'minutes',
    role: 'developer',
    why: "A page marked noindex is left out of search indexes, and Google's AI features use only indexed pages that may be quoted. Keep the rule on pages you mean to hide.",
  },
  sitemap: {
    title: 'Publish a sitemap',
    effort: 'hour',
    role: 'developer',
    why: 'A sitemap lists the pages you want crawled and when they changed, which helps crawlers find and refresh them.',
  },
  'app-shell-ssr': {
    title: 'Render the content on the server',
    effort: 'half-day',
    role: 'developer',
    why: 'The HTML of this page is an empty shell that JavaScript fills in. AI crawlers fetch the HTML and do not run JavaScript, so they receive almost none of the content.',
  },
  'bot-challenge': {
    title: 'Check how your bot protection treats AI crawlers',
    effort: 'hour',
    role: 'owner',
    why: "Botside's request got a bot challenge instead of the page. Botside is an unverified client, and bot protection can treat verified crawlers differently, so look at its settings before you change anything.",
  },
  'content-signals': {
    title: 'State your Content-Signal preferences (optional)',
    effort: 'minutes',
    role: 'owner',
    why: 'Optional. Content Signals let robots.txt say whether your content may be used for search, AI answers or AI training. The policy is new, and how crawlers honour it cannot be measured yet.',
  },
  'semantic-html': {
    title: 'Tidy the page structure',
    effort: 'hour',
    role: 'developer',
    why: 'Agents that browse a page use its headings, landmarks and labels to find their way. This is an emerging practice with a low weight in the score.',
  },
};

/** A fix without its snippets: `{ id, title, effort, role, why }`. */
export function fixMeta(id: FixId): Omit<Fix, 'snippets'> {
  return { id, ...FIX_META[id] };
}
