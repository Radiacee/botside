import type { Metadata } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import { SiteFooter } from '@/components/ui/site-footer';
import { SiteHeader } from '@/components/ui/site-header';
import { PAGES } from '@/lib/pages';
import { siteUrl } from '@/lib/site';
import { pageMetadata } from './_lib/metadata';
import './globals.css';

const bricolageGrotesque = localFont({
  src: './fonts/bricolage-grotesque-latin-wght-normal.woff2',
  weight: '200 800',
  style: 'normal',
  variable: '--font-sans',
});

const jetBrainsMono = localFont({
  src: './fonts/jetbrains-mono-latin-wght-normal.woff2',
  weight: '100 800',
  style: 'normal',
  variable: '--font-mono',
});

// The home page's description and share card for every page that sets none; no canonical
// link here, because a canonical link belongs to each page.
const home = pageMetadata(PAGES.home);

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: PAGES.home.title, template: '%s · Botside' },
  description: home.description,
  openGraph: home.openGraph,
  twitter: home.twitter,
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${bricolageGrotesque.variable} ${jetBrainsMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <a href="#main" data-ui="skip-link">
          Skip to content
        </a>
        <SiteHeader />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
