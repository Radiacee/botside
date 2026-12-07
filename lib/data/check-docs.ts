import type { CheckId } from '../ids';
import { POLICY } from './policy-facts';

/** What a check's page says about it: what it tests, how it decides, and what it cannot tell. */
export interface CheckDoc {
  tests: string;
  decides: string;
  limits: string;
}

/**
 * The texts of the check pages (`/checks/<id>`), one set per check. Every number comes from
 * `POLICY` (U10), and each sentence was read against the check's `run` function: a text says
 * nothing the check does not do.
 */
export const CHECK_DOCS: Readonly<Record<CheckId, CheckDoc>> = {
  'reach.fetch': {
    tests:
      'Botside requests the page as BotsideBot: a plain GET, no cookies, no JavaScript, and looks at what comes back.',
    decides:
      'Pass: an HTML page with a success status. Warning: a bot challenge instead of the page, or instead of robots.txt, which keeps Botside from the page. Fail: an error status, an answer that is not an HTML page, or no connection at all.',
    limits:
      'Botside is an unverified client on a cloud network. A challenge shows how unknown clients are treated; verified AI crawlers may still get the page.',
  },
  'reach.robots-ai': {
    tests:
      "Botside reads robots.txt and evaluates this page's path for every AI crawler it knows, the way the robots standard prescribes.",
    decides:
      'Fail: Googlebot or bingbot is blocked, or every AI search crawler is, or robots.txt cannot be fetched or answers with a server error, which crawlers must read as "everything disallowed". Warning: some AI search crawlers, or assistants that follow robots.txt, are blocked. Unknown: a bot challenge came instead of robots.txt. Training crawlers are listed, never scored.',
    limits:
      'robots.txt binds only crawlers that follow it. Botside does not test firewall rules or what a crawler does in practice.',
  },
  'reach.indexability': {
    tests:
      "Botside looks for noindex and snippet limits in the page's robots meta tags and in the X-Robots-Tag header.",
    decides:
      'Fail: noindex. Warning: nosnippet, or a snippet length of zero. Pass otherwise.',
    limits:
      'It reads this one response. Rules addressed to crawlers other than Googlebot and Bingbot are not evaluated.',
  },
  'reach.sitemap': {
    tests:
      'Botside fetches the sitemap that robots.txt names, or /sitemap.xml, and checks that it parses and lists pages or child sitemaps.',
    decides:
      'Pass: a sitemap with entries; the summary notes missing last-modified dates. Warning: none found, one that lists nothing, or one that does not parse.',
    limits:
      'Botside reads the first sitemap file only and does not check that every page is in it.',
  },
  'reach.redirects-canonical': {
    tests:
      "Botside follows the page's redirects and compares the canonical link with the address the page ended on.",
    decides: `Fail: the final address is not HTTPS. Warning: more than ${POLICY.redirectsOk} redirects, or a canonical that points somewhere else. Pass otherwise.`,
    limits:
      'One request from one region. Redirects that depend on location or cookies can differ.',
  },
  'reach.content-signals': {
    tests:
      'Botside reports the Content-Signal preferences in the robots.txt group that applies to every crawler.',
    decides:
      'Always informational: it lists the preferences found, or says that none are declared.',
    limits:
      'Content Signals state a preference. Whether crawlers honour them cannot be measured yet.',
  },
  'read.raw-text': {
    tests:
      'Botside extracts the visible text from the HTML as it was delivered, without scripts, styles and hidden elements, and counts the words.',
    decides: `Fail: an empty app shell, which is a root element with almost no text. Warning: fewer than ${POLICY.thinTextWords} words. Pass otherwise.`,
    limits: `Botside does not run JavaScript, on purpose: it shows what a crawler that does not run it receives. A page larger than ${POLICY.maxHtmlMegabytes} MB is read up to that size, and too little text in that part is reported as unknown, not as a fail.`,
  },
  'read.key-facts': {
    tests:
      "On a product page Botside looks for the product's name, price, availability and description in the visible text, and for shipping and returns policy links that robots.txt lets crawlers read. On any other page of a store it samples one product page, and a second one when the first asks search engines not to index it.",
    decides:
      'Fail: a fact is in neither the text nor the structured data. Warning: a fact is only in structured data, or the policy pages are missing or blocked. Unknown: every sampled product page is noindex. Not applicable on a site that sells nothing.',
    limits:
      'Prices are found by pattern, which can miss an unusual format. One product page stands for the store.',
  },
  'read.reviews-visible': {
    tests:
      'When a known review-widget script is on a product page, or on the sampled one, Botside checks whether a rating or a review count is also in the HTML.',
    decides:
      'Warning: the widget loads in the browser and no rating is in the HTML. Pass: a rating is in the text or the structured data. Not applicable without a known widget, or on a site that sells nothing.',
    limits:
      'Botside recognises a fixed list of widget vendors. The warning describes the page, not the vendor.',
  },
  'read.metadata-in-head': {
    tests:
      'Botside looks for the title, the meta description and the Open Graph title, description and image, and whether they sit in the head or only in the body.',
    decides:
      'Fail: no title at all. Warning: an item is missing, or is only in the body, which happens with streamed metadata. Pass otherwise.',
    limits:
      'Botside checks presence and position, not wording or image quality.',
  },
  'read.semantic-html': {
    tests:
      'Botside counts first-level headings and main landmarks, and looks at the language attribute, image alt texts and labelled form fields.',
    decides:
      'Warning when one of them falls short. Never a fail, and a low weight in the score.',
    limits:
      'A count cannot judge whether headings and labels make sense to a person.',
  },
  'google.jsonld-valid': {
    tests:
      'Botside parses every JSON-LD block on the page, and on the sampled product page, and lists the types it finds.',
    decides:
      'Fail: a block that does not parse. Pass: every block parses. Info: no JSON-LD.',
    limits:
      'It checks that the JSON parses, not that every property is valid vocabulary.',
  },
  'google.product-listing': {
    tests:
      "Botside compares the product's structured data, on a product page or the sampled one, with what Google requires for merchant listings: a name, an image, and one offer with a price above zero and a currency.",
    decides:
      'Fail: a required property is missing, or the offer is a price range. Pass: all are present. Unknown: every sampled product page is noindex. Not applicable on a site that sells nothing.',
    limits:
      'Eligibility is necessary, not sufficient: Google decides what it shows. Botside reads JSON-LD and reports microdata as not read.',
  },
  'google.product-recommended': {
    tests:
      'Botside lists which properties Google recommends for merchant listings are absent: availability, brand, an identifier, a description, a rating, shipping details and a return policy.',
    decides:
      'Warning: one or more are absent. Pass: all are present. Not applicable without Product structured data.',
    limits:
      'Recommended properties are optional. Add only what your pages can back up.',
  },
  'google.organization': {
    tests:
      'On a home page Botside looks for Organization or LocalBusiness data with a name and a web address.',
    decides:
      'Warning: none found, or one without a name or a web address. Pass otherwise. Never a fail. Not applicable off the home page.',
    limits: 'No effect of this data on AI citations has been measured.',
  },
  'agents.ucp-profile': {
    tests:
      "On a store Botside requests /.well-known/ucp and reads the profile's version and capabilities.",
    decides:
      'Informational on a store, and not applicable on a site that sells nothing. On Shopify a valid profile is listed under "Handled for you".',
    limits:
      'The protocol is new. Botside reads the profile leniently and does not test the endpoints it names. A profile counts as valid when it is JSON with a ucp object that names a version. Botside lists the capabilities it can read by name, and says so when it finds none.',
  },
  'agents.discovery-files': {
    tests:
      'Botside requests /llms.txt, and /agents.md on Shopify, and checks their basic format.',
    decides:
      'Always informational: it lists the files found, with their size, title line and number of links.',
    limits:
      'Studies found that most llms.txt files are never fetched by AI crawlers, and found no link to AI citations. Botside reports the files; it does not recommend them as a fix.',
  },
  'agents.markdown-negotiation': {
    tests:
      'Botside requests the page once more with the header Accept: text/markdown and reports whether Markdown came back.',
    decides:
      'Always informational. Most sites answer with HTML, which is normal.',
    limits:
      'Only the Accept header is tested. Other ways of serving Markdown are not. The request is not sent when robots.txt disallows the page, or when the page ended on another site whose robots.txt Botside did not read.',
  },
};
