import { OPT_OUT_COMMENT, optOutGroup } from './robots-txt';
import { TRAINING_TOKENS } from './vocabulary';

/*
 * Shopify's templates/robots.txt.liquid, which replaces the robots.txt Shopify generates:
 * the documented loop over robots.default_groups (D1), then Botside's training opt-out in
 * plain text. Its white-space control puts each rule on its own line.
 */

/** Asks for a copy of the current robots.txt to compare with the template's output. */
export const SAVE_AND_COMPARE =
  "Save a copy of your current /robots.txt first, and compare it with the new file after you publish. Shopify says a custom template's output does not always match the file it generates itself.";

/** The first two caveats of every fix that gives this template. */
export const SHOPIFY_ROBOTS_CAVEATS: readonly string[] = [
  SAVE_AND_COMPARE,
  'This file replaces any templates/robots.txt.liquid your theme already has. Rules that the old template added are not carried over: put the ones you still want below the loop.',
];

// D1's inner loop, skipping the default rule that blocks policy pages and its
// locale-prefixed form (`/*/policies/`, an Appendix B item).
const RULES_WITHOUT_POLICIES = [
  '    {%- assign skip_rule = false -%}',
  "    {%- if rule.directive == 'Disallow' -%}",
  "      {%- if rule.value == '/policies/' or rule.value == '/*/policies/' -%}",
  '        {%- assign skip_rule = true -%}',
  '      {%- endif -%}',
  '    {%- endif -%}',
  '    {%- unless skip_rule -%}',
  '      {{ rule }}',
  '    {%- endunless -%}',
];

/**
 * The template: Shopify's default rules, without the policies rule when `unblockPolicies`,
 * then the training opt-out of `optOut`. Without an opt-out, nothing public follows the
 * loop; a Liquid comment holds an example to move out of it.
 */
export function shopifyRobotsTemplate(input: {
  unblockPolicies: boolean;
  optOut: readonly string[];
}): string {
  const group = optOutGroup(input.optOut);
  return [
    '{%- comment -%}',
    input.unblockPolicies
      ? "  Shopify's default robots.txt rules, without the rule that blocks policy pages."
      : "  Shopify's default robots.txt rules.",
    '  Custom rules go below the loop.',
    '{%- endcomment -%}',
    '{% for group in robots.default_groups %}',
    '  {{- group.user_agent }}',
    '',
    '  {%- for rule in group.rules -%}',
    ...(input.unblockPolicies ? RULES_WITHOUT_POLICIES : ['    {{ rule }}']),
    '  {%- endfor -%}',
    '',
    '  {%- if group.sitemap != blank -%}',
    '    {{ group.sitemap }}',
    '  {%- endif -%}',
    '{% endfor %}',
    '',
    ...(group === ''
      ? [
          '{%- comment -%}',
          '  Optional: to opt out of AI model training, move the lines below out of this comment.',
          '  It does not affect AI search.',
          '',
          ...linesOf(optOutGroup(TRAINING_TOKENS)),
          '{%- endcomment -%}',
        ]
      : [`# ${OPT_OUT_COMMENT}`, ...linesOf(group)]),
    '',
  ].join('\n');
}

function linesOf(text: string): string[] {
  return text.trimEnd().split('\n');
}
