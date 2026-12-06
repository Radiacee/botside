import type { Platform } from '../ids';
import type { FixGenerator, Snippet } from '../types';
import { instructions } from './instructions';
import { fixMeta } from './meta';

const CONFIRM =
  "Confirm it: view the page's source, or fetch the page without JavaScript, and look for your headline and main text.";
const RENDER =
  'Render the main content on the server, with server rendering, static generation or prerendering, so that the first HTML response holds the title, the headings and the text.';
const THEME_TEXT =
  'Content that your theme prints is already in the HTML, so move text that an app or a script injects into the theme or the page content.';

// How each platform puts the content in the first HTML response.
const PLATFORM_STEP: Record<Platform, string> = {
  shopify: THEME_TEXT,
  html: "Use your framework's server rendering, or add a prerender step to your build.",
  wordpress: THEME_TEXT,
  webflow:
    'Content you build in the Designer is already in the HTML, so move text that a custom-code embed injects into the page itself.',
  nextjs:
    "Render the page's content in Server Components and fetch its data on the server, not in `useEffect`.",
};
const INTERACTION =
  'Keep JavaScript for interaction, such as menus, filters and the cart.';
const RESCAN = 'Scan the page with Botside again and compare the word count.';

/** How to put the page's content in the HTML that crawlers fetch. */
export const fix: FixGenerator = {
  id: 'app-shell-ssr',
  generate() {
    const steps = (platform: Platform): Snippet =>
      instructions([
        CONFIRM,
        RENDER,
        PLATFORM_STEP[platform],
        INTERACTION,
        RESCAN,
      ]);
    return {
      ...fixMeta('app-shell-ssr'),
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
