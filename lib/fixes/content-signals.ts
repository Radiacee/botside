import type { Platform } from '../ids';
import type { FixGenerator } from '../types';
import { fence, safeOrigin } from './escape';
import { instructions } from './instructions';
import { fixMeta } from './meta';
import { trainingOptOut } from './vocabulary';

const SIGNAL = 'Content-Signal: search=yes, ai-input=yes, ai-train=no';

// Cloudflare's example group (Appendix A).
const EXAMPLE = fence(['User-agent: *', SIGNAL, 'Allow: /'].join('\n'), 'txt');

// D1's default loop with its "add a rule to the * group" customisation, after the rules loop.
const SHOPIFY_LOOP = fence(
  [
    '{% for group in robots.default_groups %}',
    '  {{- group.user_agent }}',
    '',
    '  {%- for rule in group.rules -%}',
    '    {{ rule }}',
    '  {%- endfor -%}',
    '',
    "  {%- if group.user_agent.value == '*' -%}",
    `    {{ '${SIGNAL}' }}`,
    // Not D1's `{%- endif -%}`: without a left strip the line keeps its newline.
    '{% endif -%}',
    '',
    '  {%- if group.sitemap != blank -%}',
    '    {{ group.sitemap }}',
    '  {%- endif -%}',
    '{% endfor %}',
  ].join('\n'),
  'liquid',
);

const INTRO =
  'Content Signals are a line in a robots.txt group, like the `Content-Signal:` line in the example below. Choose `yes` or `no` for each of `search`, `ai-input` and `ai-train`.';
const OPT_OUT =
  'In the example, `ai-train=no` matches the training opt-out your robots.txt already has.';
// On Shopify the step before it is about the template, so it names the line.
const blocksNothing = (platform: Platform): string =>
  `${platform === 'shopify' ? 'The line' : 'It'} states a preference and blocks nothing: the rest of the file works as before.`;

// Where each platform edits its robots.txt, and how the line gets into the `*` group.
const ADD: Record<Platform, readonly string[]> = {
  shopify: [
    "Save a copy of your current /robots.txt first, and compare it with the new file after you publish. Shopify says a custom template's output does not always match the file it generates itself.",
    "In your theme's code, open `templates/robots.txt.liquid`, or create it, and put the `if` block of the Liquid example below inside the default groups loop, after the rules loop. Keep its `{% endif -%}` at the start of a line, as shown, so that the line ends there.",
  ],
  html: [
    'Add the line to the `User-agent: *` group of the robots.txt file at the root of your site.',
  ],
  wordpress: [
    "Add the line to the `User-agent: *` group of your robots.txt rules: the robots.txt file in the site's root folder, or the robots.txt editor of your SEO plugin.",
  ],
  webflow: [
    'Open Site settings, then SEO, and add the line to the `User-agent: *` group in the robots.txt field.',
  ],
  nextjs: [
    `Add the line to the \`User-agent: *\` group of \`app/robots.txt\`. In \`app/robots.ts\`, add \`other: { 'Content-Signal': '${SIGNAL.slice('Content-Signal: '.length)}' }\` to the rule for \`userAgent: '*'\` instead.`,
  ],
};

/** How to add a Content-Signal line to the robots.txt `*` group. */
export const fix: FixGenerator = {
  id: 'content-signals',
  generate(ctx) {
    const optOut = trainingOptOut(ctx).length > 0 ? [OPT_OUT] : [];
    const check = `Publish the change, then open \`${safeOrigin(ctx)}/robots.txt\` to check the line.`;
    const steps = (platform: Platform, blocks: readonly string[] = [EXAMPLE]) =>
      instructions(
        [INTRO, ...optOut, ...ADD[platform], blocksNothing(platform), check],
        blocks,
      );
    return {
      ...fixMeta('content-signals'),
      snippets: {
        shopify: steps('shopify', [EXAMPLE, SHOPIFY_LOOP]),
        html: steps('html'),
        wordpress: steps('wordpress'),
        webflow: steps('webflow'),
        nextjs: steps('nextjs'),
      },
    };
  },
};
