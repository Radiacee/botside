import { z } from 'zod';
import type { FetchResult, UcpFacts } from '../types';
import { auxFileResponse } from './aux-file';
import { looksLikeHtml } from './sniff';

// The exact profile JSON is unverified (spec, Appendix B), so the schema is lenient: keys
// it does not know are allowed, and services or capabilities it cannot read count as none.
// A profile needs only a `ucp` object with a version.
const SERVICE_BINDING = z
  .looseObject({ transport: z.string().optional() })
  .catch({});
const PROFILE = z.looseObject({
  ucp: z.looseObject({
    version: z.string().min(1),
    services: z
      .record(z.string(), z.array(SERVICE_BINDING).catch([]))
      .catch({}),
    capabilities: z.record(z.string(), z.unknown()).catch({}),
  }),
});

/**
 * What a `/.well-known/ucp` fetch says about the store's UCP business profile (see
 * `auxFileResponse`). An empty body, or a catch-all route's HTML page, is no profile; any
 * other body is one, valid when it is JSON that fits the schema. `capabilities` lists the
 * capability names in document order, and `transports` each service transport once.
 */
export function ucpFromFetch(result: FetchResult | null): UcpFacts {
  const response = auxFileResponse(result);
  if (typeof response === 'string') return noProfile(response);
  const { body } = response;
  if (body.trim() === '' || looksLikeHtml(body)) return noProfile('absent');
  const profile = PROFILE.safeParse(parseJson(body));
  if (!profile.success) return noProfile('present');
  const { version, services, capabilities } = profile.data.ucp;
  const transports = new Set<string>();
  for (const bindings of Object.values(services)) {
    for (const { transport } of bindings) {
      if (transport) transports.add(transport);
    }
  }
  return {
    state: 'present',
    valid: true,
    version,
    capabilities: Object.keys(capabilities),
    transports: [...transports],
  };
}

function noProfile(state: UcpFacts['state']): UcpFacts {
  return {
    state,
    valid: false,
    version: null,
    capabilities: [],
    transports: [],
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
