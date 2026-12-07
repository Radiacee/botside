'use client';

import Link from 'next/link';

// An error boundary may import from react and next/link only (U3), so this page writes its
// own elements with the hooks of the primitives (PageShell, the buttons).
export default function ErrorPage({
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <main
      id="main"
      tabIndex={-1}
      data-ui="page"
      data-width="text"
      className="flex-1 px-5 pt-10 pb-20 outline-none md:px-8 md:pt-14 xl:px-12"
    >
      <div className="mx-auto w-full max-w-[46rem]">
        <header data-part="head">
          <h1>Something went wrong</h1>
        </header>
        <p className="measure">
          Botside could not show this page. Trying again often works.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-4">
          <button
            type="button"
            data-ui="button"
            data-variant="primary"
            onClick={() => retry()}
          >
            Try again
          </button>
          <Link href="/" data-ui="button" data-variant="secondary">
            Go to the start page
          </Link>
        </div>
      </div>
    </main>
  );
}
