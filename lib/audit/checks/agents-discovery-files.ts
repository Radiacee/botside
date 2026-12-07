import type { CheckDefinition, CheckOutcome, TextFileFacts } from '../../types';
import { listText, notRequested } from '../facts';
import { managingPlatform } from '../wording';

// A discovery file Botside asks for, by its path and its fetch.
interface DiscoveryFile {
  path: string;
  id: 'llms' | 'agentsMd';
  facts: TextFileFacts;
}

function size(bytes: number): string {
  return bytes < 1024 ? `${bytes} bytes` : `${(bytes / 1024).toFixed(1)} KB`;
}

// What Botside found at the file's path, and the basics of its format.
function describeFile({ state, bytes, hasTitle, linkCount }: TextFileFacts) {
  if (state === 'absent') return 'Not found';
  if (state === 'unknown') return 'Could not be checked';
  const title = hasTitle ? 'starts with a title' : 'no title line';
  const links = `${linkCount} ${linkCount === 1 ? 'link' : 'links'}`;
  return `Found: ${size(bytes)}, ${title}, ${links}`;
}

// "No /llms.txt was found; it is …" or "Neither /llms.txt nor /agents.md was found; both are …".
function notFound(paths: readonly string[]): string {
  return paths.length === 1
    ? `No ${paths[0]} was found; it is`
    : `Neither ${paths.join(' nor ')} was found; both are`;
}

export const check: CheckDefinition = {
  id: 'agents.discovery-files',
  group: 'agents',
  title: 'llms.txt and agents.md',
  evidence: {
    level: 'unproven',
    scope:
      'Studies found most llms.txt files are never fetched and no link to AI citations',
    sourceIds: [
      'ahrefs-llms-study',
      'seranking-llms-study',
      'shopify-agents-md',
    ],
  },
  weight: 'none',
  fixIds: ['agents-files'],
  run: (s) => {
    // agents.md is requested on Shopify only; elsewhere it is null.
    const files: DiscoveryFile[] = [
      { path: '/llms.txt', id: 'llms', facts: s.llms },
    ];
    if (s.agentsMd !== null) {
      files.push({ path: '/agents.md', id: 'agentsMd', facts: s.agentsMd });
    }
    const pathsWith = (state: TextFileFacts['state']) =>
      files
        .filter((file) => file.facts.state === state)
        .map((file) => file.path);

    if (files.every((file) => file.facts.state === 'unknown')) {
      const one = files.length === 1;
      const skipped = files.map((file) => notRequested(s, file.id));
      if (skipped.every((reason) => reason !== null)) {
        // A reason only when every file has the same one.
        const why = skipped.every((reason) => reason.why === skipped[0].why)
          ? skipped[0].why
          : '';
        return {
          status: 'unknown',
          summary: `Botside did not request ${files.map((file) => file.path).join(' or ')}${why}, so it cannot tell whether this site publishes ${one ? 'it' : 'them'}.`,
        };
      }
      // Only the files requested "did not get a usable answer"; the others were not requested.
      const sent = files.filter((_, index) => skipped[index] === null);
      const unsent = files.filter((_, index) => skipped[index] !== null);
      const notSent =
        unsent.length === 0
          ? ''
          : `, and it did not request ${unsent.map((file) => file.path).join(' or ')}`;
      return {
        status: 'unknown',
        summary: `Botside could not check for ${sent.map((file) => file.path).join(' or ')}, because the ${sent.length === 1 ? 'request' : 'requests'} did not get a usable answer${notSent}.`,
      };
    }
    const details = files.map((file) => ({
      label: file.path,
      value: describeFile(file.facts),
    }));

    const found = pathsWith('present');
    if (found.length > 0) {
      // The platform that serves these files itself, such as Shopify.
      const platform = managingPlatform(s.detection.platform, check.id);
      const outcome: CheckOutcome = {
        status: 'info',
        summary:
          platform === null
            ? `This site publishes ${listText(found)}.`
            : `Found ${listText(found)}, which ${platform} serves for this store.`,
        details,
      };
      if (platform !== null) outcome.handledByPlatform = true;
      return outcome;
    }
    return {
      status: 'info',
      summary: `${notFound(pathsWith('absent'))} optional, and studies found most llms.txt files are never fetched by AI crawlers.`,
      details,
      fixIds: ['agents-files'],
    };
  },
};
