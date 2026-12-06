import { THRESHOLDS } from '../../config';
import type { CheckDefinition, PageFacts } from '../../types';
import { pageReadable } from '../context';
import { countText, listText, unreadablePage } from '../facts';

// Alt text is judged only on pages with at least this many images.
const MIN_IMAGES = 3;

interface Issue {
  label: string;
  text: string;
}

export const check: CheckDefinition = {
  id: 'read.semantic-html',
  group: 'read',
  title: 'Semantic structure',
  evidence: {
    level: 'emerging',
    scope: 'Agents that browse use headings, landmarks and labels to navigate',
    sourceIds: [],
  },
  weight: 'low',
  fixIds: ['semantic-html'],
  run: (s) => {
    const { page } = s;
    if (!pageReadable(page)) {
      return unreadablePage(s, 'its headings, landmarks and labels');
    }
    const issues = structureIssues(page.facts);
    if (issues.length === 0) {
      return {
        status: 'pass',
        summary:
          'This page has one h1 heading, a main landmark and a language attribute, which helps agents that browse it find their way.',
      };
    }
    return {
      status: 'warn',
      summary: `This page has ${listText(issues.map((issue) => issue.text))}, which leaves agents that browse it less to navigate by.`,
      details: issues.map(({ label, text }) => ({
        label,
        value: text,
        status: 'warn',
      })),
      fixIds: ['semantic-html'],
    };
  },
};

function structureIssues(facts: PageFacts): Issue[] {
  const { h1, landmarks, lang, images, formControls } = facts;
  const issues: Issue[] = [];
  if (h1.length !== 1) {
    issues.push({
      label: 'Main heading',
      text: h1.length === 0 ? 'no h1 heading' : `${h1.length} h1 headings`,
    });
  }
  if (landmarks.main === 0) {
    issues.push({ label: 'Main landmark', text: 'no main landmark' });
  }
  if (lang === null) {
    issues.push({ label: 'Language', text: 'no language attribute' });
  }
  if (
    images.total >= MIN_IMAGES &&
    images.withAlt / images.total < THRESHOLDS.altCoverageMin
  ) {
    issues.push({
      label: 'Image alt text',
      text:
        images.withAlt === 0
          ? `${countText(images.total, 'image')} without alt text`
          : `alt text on only ${images.withAlt} of ${images.total} images`,
    });
  }
  if (
    formControls.total > 0 &&
    formControls.labelled / formControls.total < THRESHOLDS.labelCoverageMin
  ) {
    issues.push({
      label: 'Form labels',
      text:
        formControls.labelled === 0
          ? `${countText(formControls.total, 'form field')} without a label`
          : `labels on only ${formControls.labelled} of ${formControls.total} form fields`,
    });
  }
  return issues;
}
