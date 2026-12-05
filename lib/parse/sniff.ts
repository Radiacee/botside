const HTML_CONTENT_TYPE = /^(?:text\/html|application\/xhtml\+xml)/i;
// Leading whitespace, then the start of an HTML document. `\s` also matches a byte order mark.
const HTML_START = /^\s*(?:<!doctype html|<html|<head|<body)/i;

/** Whether a response is an HTML page, judged by its content type or else by how its body starts. */
export function looksLikeHtml(
  body: string,
  contentType?: string | null,
): boolean {
  if (contentType && HTML_CONTENT_TYPE.test(contentType)) return true;
  return HTML_START.test(body);
}
