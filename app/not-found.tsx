import type { Metadata } from 'next';
import Link from 'next/link';
import { PageShell } from '@/components/ui/page-shell';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <PageShell title="Page not found" width="text">
      <p className="measure">
        Botside has no page at this address. It may have moved, or the address
        may have a typing error.
      </p>
      <ul className="mt-6 grid gap-2">
        <li>
          <Link href="/">Audit a page</Link>
        </li>
        <li>
          <Link href="/methodology">Read how Botside audits a page</Link>
        </li>
      </ul>
    </PageShell>
  );
}
