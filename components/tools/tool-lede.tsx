import Link from 'next/link';
import type { ReactElement, ReactNode } from 'react';
import { Stamp } from '@/components/ui/stamp';
import { getCheck } from '@/lib/audit/registry';
import type { CheckId } from '@/lib/ids';
import { checkPath } from '@/lib/pages';

/** A tool page's lede: what the tool makes, the evidence stamp of the check it answers, and that check's page. */
export function ToolLede(props: {
  checkId: CheckId;
  children: ReactNode;
}): ReactElement {
  const { evidence } = getCheck(props.checkId);
  return (
    <>
      <p>{props.children}</p>
      <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-base">
        <Stamp level={evidence.level} scope={evidence.scope} />
        <Link href={checkPath(props.checkId)}>How Botside checks this</Link>
      </p>
    </>
  );
}
