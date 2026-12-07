import { llmsTxt } from '@/lib/site-files';
import { siteUrl } from '@/lib/site';

/** Botside's own llms.txt. It reads nothing from the request, so it is prerendered (fact V12). */
export function GET(): Response {
  return new Response(llmsTxt(siteUrl()), {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}
