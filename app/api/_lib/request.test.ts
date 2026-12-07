import { describe, expect, it } from 'vitest';
import {
  fileHost,
  MAX_BODY_BYTES,
  mediaTypeOf,
  readFormBody,
  readJsonBody,
  readText,
} from './request';

function post(body: BodyInit | null, headers: Record<string, string> = {}) {
  return new Request('http://127.0.0.1/api/x', {
    method: 'POST',
    body,
    headers,
  });
}

/** A request whose body sends `first`, then fails before its end. */
function brokenPost(contentType: string): Request {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"url":'));
      controller.error(new Error('the connection was reset'));
    },
  });
  return new Request('http://127.0.0.1/api/x', {
    method: 'POST',
    body,
    headers: { 'content-type': contentType },
    duplex: 'half',
  } as RequestInit);
}

async function problemOf(
  response: unknown,
): Promise<{ status: number; code: unknown; detail: unknown }> {
  expect(response).toBeInstanceOf(Response);
  const answer = response as Response;
  const body = (await answer.json()) as { code: unknown; detail: unknown };
  return { status: answer.status, code: body.code, detail: body.detail };
}

const JSON_TYPE = 'Application/JSON; charset=UTF-8';
const FORM_TYPE = 'Application/X-WWW-Form-URLEncoded; Charset=UTF-8';

describe('MAX_BODY_BYTES', () => {
  it('is 8 KB', () => {
    expect(MAX_BODY_BYTES).toBe(8 * 1024);
  });
});

describe('mediaTypeOf', () => {
  it('is the content type in lower case, without parameters', () => {
    expect(mediaTypeOf(post('', { 'content-type': JSON_TYPE }))).toBe(
      'application/json',
    );
    expect(mediaTypeOf(post('', { 'content-type': ' Text/Plain ' }))).toBe(
      'text/plain',
    );
  });

  it('is undefined without a content type', () => {
    expect(mediaTypeOf(post(null))).toBeUndefined();
  });
});

describe('readJsonBody', () => {
  it('reads a JSON body whose content type carries a charset parameter in upper case', async () => {
    expect(
      await readJsonBody(
        post('{"url":"https://a.example/"}', { 'content-type': JSON_TYPE }),
      ),
    ).toEqual({ value: { url: 'https://a.example/' } });
  });

  it.each([
    ['another media type', { 'content-type': 'text/plain' }],
    ['no content type', {}],
  ])('refuses %s with 415', async (_label, headers) => {
    // A byte body, unlike a string, gets no content type of its own.
    const body = new TextEncoder().encode('{}');
    expect(await problemOf(await readJsonBody(post(body, headers)))).toEqual({
      status: 415,
      code: 'invalid-request',
      detail: 'Send the request body as application/json.',
    });
  });

  it('refuses a body over the limit with 413', async () => {
    expect(
      await problemOf(
        await readJsonBody(
          post(`"${'x'.repeat(MAX_BODY_BYTES)}"`, {
            'content-type': JSON_TYPE,
          }),
        ),
      ),
    ).toEqual({
      status: 413,
      code: 'invalid-request',
      detail: 'The request body is larger than 8 KB.',
    });
  });

  it('names a limit that is not whole kilobytes in bytes', async () => {
    const answer = await problemOf(
      await readJsonBody(
        post(`"${'x'.repeat(1_499)}"`, { 'content-type': JSON_TYPE }),
        1_500,
      ),
    );
    expect(answer).toEqual({
      status: 413,
      code: 'invalid-request',
      detail: 'The request body is larger than 1500 bytes.',
    });
  });

  it('applies a limit of its own', async () => {
    const answer = await problemOf(
      await readJsonBody(
        post(`"${'x'.repeat(2048)}"`, { 'content-type': JSON_TYPE }),
        1024,
      ),
    );
    expect(answer).toMatchObject({
      status: 413,
      detail: 'The request body is larger than 1 KB.',
    });
  });

  it.each([
    ['is not JSON', post('{"url":', { 'content-type': JSON_TYPE })],
    [
      'is not UTF-8',
      post(new Uint8Array([0x22, 0xff, 0x22]), { 'content-type': JSON_TYPE }),
    ],
    ['cannot be read to its end', brokenPost(JSON_TYPE)],
  ])('gives no value for a body that %s', async (_label, request) => {
    expect(await readJsonBody(request)).toEqual({ value: undefined });
  });
});

describe('readFormBody', () => {
  it('reads the fields of a form whose content type carries a parameter in upper case', async () => {
    const fields = await readFormBody(
      post('url=https%3A%2F%2Fa.example%2F&platform=shopify', {
        'content-type': FORM_TYPE,
      }),
    );
    expect(fields).toBeInstanceOf(URLSearchParams);
    expect(Object.fromEntries(fields as URLSearchParams)).toEqual({
      url: 'https://a.example/',
      platform: 'shopify',
    });
  });

  it('refuses another media type with 415', async () => {
    expect(
      await problemOf(
        await readFormBody(post('url=x', { 'content-type': JSON_TYPE })),
      ),
    ).toEqual({
      status: 415,
      code: 'invalid-request',
      detail: 'Send the request body as application/x-www-form-urlencoded.',
    });
  });

  it('refuses a body over the limit with 413', async () => {
    expect(
      await problemOf(
        await readFormBody(
          post(`url=${'x'.repeat(MAX_BODY_BYTES)}`, {
            'content-type': FORM_TYPE,
          }),
        ),
      ),
    ).toEqual({
      status: 413,
      code: 'invalid-request',
      detail: 'The request body is larger than 8 KB.',
    });
  });

  it.each([
    [
      'is not UTF-8',
      post(new Uint8Array([0x75, 0xff]), { 'content-type': FORM_TYPE }),
    ],
    ['cannot be read to its end', brokenPost(FORM_TYPE)],
  ])('refuses a body that %s with 400', async (_label, request) => {
    expect(await problemOf(await readFormBody(request))).toEqual({
      status: 400,
      code: 'invalid-request',
      detail: 'The request body could not be read.',
    });
  });
});

describe('readText', () => {
  it('reads a UTF-8 body within the limit', async () => {
    expect(await readText(post('url=caf%C3%A9 é'), 64)).toBe('url=caf%C3%A9 é');
    expect(await readText(post(null), 64)).toBe('');
  });

  it('refuses a body over the limit, by its content-length or by what it sends', async () => {
    expect(
      await readText(post('x', { 'content-length': '65' }), 64),
    ).toBeNull();
    expect(await readText(post('x'.repeat(65)), 64)).toBeNull();
  });

  it('throws on a body that is not UTF-8', async () => {
    await expect(
      readText(post(new Uint8Array([0xff, 0xfe])), 64),
    ).rejects.toThrow();
  });
});

describe('fileHost', () => {
  it('keeps a plain host and replaces anything else', () => {
    expect(fileHost('https://lumen-candle.example/products/x')).toBe(
      'lumen-candle.example',
    );
    expect(fileHost('http://[::1]/')).toBe('report');
    expect(fileHost('not a url')).toBe('report');
  });
});
