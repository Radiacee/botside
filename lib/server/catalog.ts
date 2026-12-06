import type { Platform } from '../ids';
import type {
  CatalogNotice,
  CatalogSortKey,
  CatalogView,
} from '../report/view-types';
import type { AuditReport } from '../types';
import type { Caller } from './admission';
import type { Runtime } from './runtime';

/** What the report's product data section shows. Task 12 replaces this stub. */
export async function catalogViewFor(
  runtime: Runtime,
  input: {
    report: AuditReport;
    shown: Platform;
    platform: Platform | null;
    notice: CatalogNotice | null;
    sort: CatalogSortKey;
  },
): Promise<CatalogView> {
  void runtime;
  void input;
  return { kind: 'none' };
}

export type CatalogOutcome =
  | { kind: 'redirect'; location: string }
  | { kind: 'problem'; status: 400 | 403; code: string; message: string };

/** Samples a store's product data for a cached report, then says where to send the browser. Task 12 replaces this stub. */
export async function runCatalog(
  runtime: Runtime,
  input: {
    rawUrl: string;
    platform: string | null;
    caller: Caller;
    env?: Record<string, string | undefined>;
  },
): Promise<CatalogOutcome> {
  void runtime;
  void input;
  return {
    kind: 'problem',
    status: 400,
    code: 'invalid-request',
    message: 'The product data sample is not available yet.',
  };
}
