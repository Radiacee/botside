import type { RouteResponse, SiteDefinition } from '../../server';
import { bigPage, gzipBomb, latin1Page, pixelPng, sjisPage } from './bodies';

// One route per network behaviour the engine must survive; /ok is the plain page, and
// robots.txt (in public/) disallows /blocked/.

const ORIGIN = 'https://behaviors.example';
const HTML = 'text/html; charset=utf-8';

function redirect(status: number, location: string): RouteResponse {
  return { status, headers: { location } };
}

export const site: SiteDefinition = {
  routes: {
    '/redirect-loop': redirect(302, `${ORIGIN}/redirect-loop`),
    // Three hops to /ok, each with a different redirect status.
    '/redirect-chain-3': redirect(301, `${ORIGIN}/redirect-chain-2`),
    '/redirect-chain-2': redirect(302, `${ORIGIN}/redirect-chain-1`),
    '/redirect-chain-1': redirect(307, `${ORIGIN}/ok`),
    // The cloud instance metadata address.
    '/redirect-private': redirect(
      302,
      'http://169.254.169.254/latest/meta-data',
    ),
    '/go': redirect(302, `${ORIGIN}/blocked/page`),
    // Headers and the first bytes of the page, then nothing until the client gives up.
    '/slow-body': {
      stallAfterHeaders: true,
      headers: { 'content-type': HTML },
      body: '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Slow page | Behaviors</title>\n',
    },
    '/big': { headers: { 'content-type': HTML }, body: bigPage },
    '/gzip-bomb': {
      headers: {
        'content-type': HTML,
        'content-encoding': 'gzip',
        'content-length': String(gzipBomb.length),
      },
      body: gzipBomb,
    },
    '/png': { headers: { 'content-type': 'image/png' }, body: pixelPng },
    '/latin1': {
      headers: { 'content-type': 'text/html; charset=windows-1252' },
      body: latin1Page,
    },
    '/sjis': { headers: { 'content-type': 'text/html' }, body: sjisPage },
  },
};
