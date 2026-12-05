import { CHECK_IDS, type CheckId } from '../ids';
import type { CheckDefinition } from '../types';
import { check as agentsDiscoveryFiles } from './checks/agents-discovery-files';
import { check as agentsMarkdownNegotiation } from './checks/agents-markdown-negotiation';
import { check as agentsUcpProfile } from './checks/agents-ucp-profile';
import { check as googleJsonldValid } from './checks/google-jsonld-valid';
import { check as googleOrganization } from './checks/google-organization';
import { check as googleProductListing } from './checks/google-product-listing';
import { check as googleProductRecommended } from './checks/google-product-recommended';
import { check as reachContentSignals } from './checks/reach-content-signals';
import { check as reachFetch } from './checks/reach-fetch';
import { check as reachIndexability } from './checks/reach-indexability';
import { check as reachRedirectsCanonical } from './checks/reach-redirects-canonical';
import { check as reachRobotsAi } from './checks/reach-robots-ai';
import { check as reachSitemap } from './checks/reach-sitemap';
import { check as readKeyFacts } from './checks/read-key-facts';
import { check as readMetadataInHead } from './checks/read-metadata-in-head';
import { check as readRawText } from './checks/read-raw-text';
import { check as readReviewsVisible } from './checks/read-reviews-visible';
import { check as readSemanticHtml } from './checks/read-semantic-html';

// Typed as a full record, so a check missing from the registry fails to compile.
const BY_ID: Record<CheckId, CheckDefinition> = {
  'reach.fetch': reachFetch,
  'reach.robots-ai': reachRobotsAi,
  'reach.indexability': reachIndexability,
  'reach.sitemap': reachSitemap,
  'reach.redirects-canonical': reachRedirectsCanonical,
  'reach.content-signals': reachContentSignals,
  'read.raw-text': readRawText,
  'read.key-facts': readKeyFacts,
  'read.reviews-visible': readReviewsVisible,
  'read.metadata-in-head': readMetadataInHead,
  'read.semantic-html': readSemanticHtml,
  'google.jsonld-valid': googleJsonldValid,
  'google.product-listing': googleProductListing,
  'google.product-recommended': googleProductRecommended,
  'google.organization': googleOrganization,
  'agents.ucp-profile': agentsUcpProfile,
  'agents.discovery-files': agentsDiscoveryFiles,
  'agents.markdown-negotiation': agentsMarkdownNegotiation,
};

/** Every check, in `CHECK_IDS` order. */
export const CHECKS: readonly CheckDefinition[] = CHECK_IDS.map(
  (id) => BY_ID[id],
);

export function getCheck(id: CheckId): CheckDefinition {
  return BY_ID[id];
}
