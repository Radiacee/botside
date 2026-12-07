/**
 * The view model of the report page and its parts: everything a component renders, as plain
 * JSON. A view crosses a `'use cache'` boundary on the static pages, so it holds no function,
 * class instance, `Date`, `Map` or `undefined`.
 */
import type {
  CatalogGapId,
  CheckId,
  FetchId,
  FixId,
  Platform,
  SourceId,
} from '../ids';
import type {
  Detail,
  EvidenceLevel,
  FactState,
  FieldState,
  Snippet,
  Status,
} from '../types';

export type SnippetLang = Snippet['lang'];
export type Inline =
  { kind: 'text'; text: string } | { kind: 'code'; text: string };
/** `html` is made by lib/highlight.ts and by nothing else (U2). */
export interface HighlightedCode {
  lang: SnippetLang;
  code: string;
  html: string;
}
export interface SourceView {
  id: SourceId;
  title: string;
  publisher: string;
  url: string;
  searchLevel: boolean;
}
export interface PlatformTab {
  platform: Platform;
  label: string;
  href: string;
  current: boolean;
  detected: boolean;
}
export type SnippetView =
  | {
      kind: 'code';
      platform: Platform;
      filename: string | null;
      code: HighlightedCode;
      caveats: string[];
    }
  | {
      kind: 'instructions';
      platform: Platform;
      steps: Inline[][];
      blocks: HighlightedCode[];
      caveats: string[];
    };
export interface FixView {
  id: FixId;
  anchor: string; // 'fix-product-jsonld'
  title: string;
  effort: string;
  role: string;
  why: string;
  platformName: string; // the platform whose version is shown
  snippet: SnippetView | null; // null: this fix has no version for that platform
  tabs: PlatformTab[]; // the platforms this fix has a version for
}
export interface CheckView {
  id: CheckId;
  anchor: string; // 'check-reach-fetch'
  title: string;
  status: Status;
  statusLabel: string;
  evidence: { level: EvidenceLevel; label: string; scope: string };
  weightNote: string;
  summary: string;
  details: Detail[];
  appliesTo: string | null; // 'Checked on the sampled product page.' or null
  sources: SourceView[];
  docsHref: string; // /checks/<id>
  managedNote: string | null; // the platform's note when it handles this (lib/data/platform-managed.ts)
  fixes: FixView[]; // printed under this check
  fixRefs: { title: string; anchor: string }[]; // offered here, printed under an earlier check
}
export interface FetchRowView {
  id: FetchId;
  label: string;
  state: 'pending' | 'done' | 'failed' | 'skipped';
  url: string | null;
  outcome: string;
  time: string | null;
  size: string | null;
}
export type ScoreView =
  | {
      assessable: true;
      score: number;
      reach: number | null;
      read: number | null;
      capNote: string | null;
      assessed: number;
      total: number;
    }
  | { assessable: false; reason: string; assessed: number; total: number };
export interface ReportView {
  mode: 'live' | 'sample';
  url: string;
  href: string | null;
  host: string;
  scannedAt: string;
  region: string | null;
  platform: {
    detected: Platform;
    detectedName: string;
    confidence: string;
    signals: string[];
    shown: Platform;
    shownName: string;
    overridden: boolean;
    undetected: boolean; // no platform signal: the detection's confidence is `low`
  };
  tabs: PlatformTab[];
  samplePage: { url: string; href: string | null } | null;
  score: ScoreView;
  botView: {
    excerpt: string;
    truncated: boolean;
    wordCount: number;
    size: string;
    facts: { label: string; state: FactState; stateLabel: string }[];
  };
  fixList: CheckView[];
  google: CheckView[];
  handled: CheckView[];
  optional: CheckView[];
  passed: CheckView[];
  notAssessed: CheckView[];
  notApplicable: CheckView[];
  googleVerdict: {
    state: 'eligible' | 'not-eligible' | 'not-assessed' | 'not-applicable';
    label: string;
    missingRequired: string[];
    missingRecommended: string[];
  }; // display labels (propertyLabel), not the engine's names
  fetches: FetchRowView[];
  actions: {
    rescan: { url: string; platform: Platform | null } | null; // null on a sample
    rescanWait: string | null; // 'You can re-scan in 30 seconds.'
    markdownHref: string | null; // /api/export?…; null on a sample
    email: { subject: string; body: string } | null; // null on a sample
  };
  hire: { url: string; name: string };
}
export type CatalogNotice =
  'rate-limited' | 'busy' | 'no-report' | 'not-shopify';
export type CatalogSortKey = 'gaps' | 'title' | 'words' | 'images';
export interface CatalogRowView {
  handle: string;
  title: string;
  href: string | null;
  words: string;
  images: string;
  variants: string; // a number as text, or 'not read'
  sku: FieldState;
  vendor: FieldState;
  productType: FieldState;
  barcode: FieldState;
  gaps: { id: CatalogGapId; label: string }[];
  unknown: { id: CatalogGapId; label: string }[];
}
export type CatalogView =
  | { kind: 'none' } // not a Shopify report: no section
  | { kind: 'offer'; url: string; platform: Platform | null } // the form that asks for a sample
  | {
      kind: 'sample';
      summary: string;
      sampledAt: string;
      rows: CatalogRowView[];
      atLimit: boolean;
      csvHref: string | null;
      sort: {
        key: CatalogSortKey;
        hrefs: Record<CatalogSortKey, string>;
      } | null;
    }
  | { kind: 'unavailable'; summary: string } // the sample ran and could not read the data
  | {
      kind: 'refused';
      message: string;
      url: string;
      platform: Platform | null;
    };
export type SummaryNotice = 'rate-limited' | 'no-report';
export type SummarySource = 'model' | 'fallback';
export type SummaryView =
  | { kind: 'none' } // the summary is off, or this is a sample
  | {
      kind: 'offer';
      url: string;
      platform: Platform | null;
      usesModel: boolean;
    }
  | {
      kind: 'summary';
      text: string;
      source: SummarySource;
      model: string | null;
    }
  | {
      kind: 'refused';
      message: string;
      url: string;
      platform: Platform | null;
      usesModel: boolean;
    };
