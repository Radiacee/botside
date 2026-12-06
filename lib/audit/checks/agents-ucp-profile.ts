import type { CheckDefinition, CheckOutcome } from '../../types';
import { pageReadable } from '../context';
import { listText, notRequested, unreadablePage } from '../facts';
import { clip, managingPlatform } from '../wording';

// The details name at most this many capabilities and count the rest.
const MAX_CAPABILITIES_NAMED = 8;

// Plain-language names of UCP capabilities. The exact profile JSON is unverified (spec,
// Appendix B), so this table is easy to change, and a name it does not hold is shown as
// given, without the `dev.ucp.` prefix.
const CAPABILITY_NAMES = new Map([
  ['dev.ucp.shopping.checkout', 'Checkout'],
  ['dev.ucp.shopping.cart', 'Cart'],
  ['dev.ucp.shopping.order', 'Orders'],
  ['dev.ucp.shopping.fulfillment', 'Shipping and pickup options'],
  ['dev.ucp.shopping.discount', 'Discount codes'],
  ['dev.ucp.shopping.buyer_consent', 'Buyer consent'],
  ['dev.ucp.shopping.ap2_mandate', 'Agent payment mandates (AP2)'],
  ['dev.ucp.shopping.catalog.search', 'Product search'],
  ['dev.ucp.shopping.catalog.lookup', 'Product lookup'],
  ['dev.ucp.common.identity_linking', 'Account linking'],
]);

function capabilityName(capability: string): string {
  return (
    CAPABILITY_NAMES.get(capability) ??
    clip(capability.replace(/^dev\.ucp\./, ''))
  );
}

const UCP_PATH = '/.well-known/ucp';

export const check: CheckDefinition = {
  id: 'agents.ucp-profile',
  group: 'agents',
  title: 'Agentic checkout profile (UCP)',
  evidence: {
    level: 'emerging',
    scope: 'Universal Commerce Protocol; platform-managed on Shopify',
    sourceIds: ['shopify-ucp-profiles'],
  },
  weight: 'none',
  fixIds: [],
  run: (s) => {
    if (!pageReadable(s.page)) {
      return unreadablePage(s, 'whether a UCP profile applies to this site');
    }
    if (s.siteType === 'site') {
      return {
        status: 'na',
        summary:
          'This looks like a content site rather than a store, so a checkout profile for AI agents does not apply.',
      };
    }
    const { ucp } = s;
    if (ucp.state === 'unknown') {
      const skipped = notRequested(s, 'ucp');
      if (skipped !== null) {
        return {
          status: 'unknown',
          summary: `Botside did not request ${UCP_PATH}${skipped.why}, so it cannot tell whether this store publishes a UCP profile.`,
        };
      }
      return {
        status: 'unknown',
        summary: `Botside could not check ${UCP_PATH}, because the request did not get a usable answer.`,
      };
    }
    // The platform that serves the profile itself, such as Shopify.
    const platform = managingPlatform(s.detection.platform, check.id);

    if (ucp.state === 'present' && ucp.valid) {
      const version =
        ucp.version === null ? '' : ` (version ${clip(ucp.version)})`;
      const count = ucp.capabilities.length;
      // The parser reads a capability list it cannot read as none, so an empty list does not
      // show that the profile has no capabilities.
      const lists =
        count === 0
          ? 'and Botside found no capability list it could read in it'
          : `which lists ${count === 1 ? 'one capability' : `${count} capabilities`} for AI agents`;
      const outcome: CheckOutcome = {
        status: 'info',
        summary:
          platform === null
            ? `This store publishes a UCP profile${version}, ${lists}.`
            : `${platform} publishes this store's UCP profile${version}, ${lists}.`,
      };
      if (count > 0) {
        outcome.details = [
          {
            label: 'Capabilities',
            value: listText(
              ucp.capabilities.map(capabilityName),
              MAX_CAPABILITIES_NAMED,
            ),
          },
        ];
      }
      if (platform !== null) outcome.handledByPlatform = true;
      return outcome;
    }

    const problem =
      ucp.state === 'absent'
        ? `No UCP profile was found at ${UCP_PATH}`
        : `The file at ${UCP_PATH} is not a valid UCP profile`;
    const note =
      platform !== null
        ? `${platform} normally serves this profile itself, but it may be off for password-protected or headless stores`
        : ucp.state === 'absent'
          ? 'the protocol, which lets AI agents check out on a store, is new and optional'
          : 'AI agents that look for one cannot read it';
    return { status: 'info', summary: `${problem}; ${note}.` };
  },
};
