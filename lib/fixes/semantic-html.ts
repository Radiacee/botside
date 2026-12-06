import type { Platform } from '../ids';
import type { FixGenerator, Snippet } from '../types';
import { instructions } from './instructions';
import { fixMeta } from './meta';

// Where each platform keeps the templates the steps change.
const WHERE: Record<Platform, string> = {
  shopify:
    "Make these changes in your theme's code, in the layout, templates and sections that build the page.",
  html: 'Make these changes in the HTML files or templates that build the page.',
  wordpress:
    "Make these changes in your theme's templates, and in the page's own content for what sits inside it.",
  webflow:
    "Make these changes in the Designer, in the page and in the components it uses. A setting for the whole site, such as its language, may sit in your site's settings instead.",
  nextjs:
    'Make these changes in the layouts and pages that build the route, and in the components they render.',
};
const STRUCTURE = [
  'Give the page exactly one `h1` that names it.',
  'Wrap the main content in a `main` element.',
  'Set the `lang` attribute on the `html` element to the language of the page, such as `lang="en"`.',
  'Give every image an `alt` attribute that says what it shows, or an empty one for decoration.',
  'Give every form field a label.',
  'Scan the page with Botside again.',
];

/** How to give the page a heading, landmarks, a language and labels. */
export const fix: FixGenerator = {
  id: 'semantic-html',
  generate() {
    const steps = (platform: Platform): Snippet =>
      instructions([WHERE[platform], ...STRUCTURE]);
    return {
      ...fixMeta('semantic-html'),
      snippets: {
        shopify: steps('shopify'),
        html: steps('html'),
        wordpress: steps('wordpress'),
        webflow: steps('webflow'),
        nextjs: steps('nextjs'),
      },
    };
  },
};
