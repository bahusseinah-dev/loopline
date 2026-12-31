import type { Express } from 'express';
import request, { type Response } from 'supertest';
import { expect } from 'vitest';
import type { AuthCookie } from './auth-cookies.ts';

/** Keeps its cookies between requests, as a real browser does. */
export class Browser {
  readonly cookies = new Map<string, string>();
  readonly #app: Express;

  constructor(app: Express) {
    this.#app = app;
  }

  async post(path: string, body: object = {}): Promise<Response> {
    return this.#keep(await request(this.#app).post(path).set('Cookie', this.#header()).send(body));
  }

  async get(path: string): Promise<Response> {
    return this.#keep(await request(this.#app).get(path).set('Cookie', this.#header()));
  }

  cookie(name: AuthCookie): string {
    const value = this.cookies.get(name);
    if (value === undefined) throw new Error(`the browser has no ${name}`);
    return value;
  }

  #header(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  #keep(res: Response): Response {
    for (const { name, value } of setCookies(res)) {
      if (value === '') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return res;
  }
}

export function setCookies(res: Response): { name: string; value: string; settings: string[] }[] {
  const lines = (res.headers['set-cookie'] ?? []) as string[];
  return lines.map((line) => {
    const [pair = '', ...settings] = line.split('; ');
    const at = pair.indexOf('=');
    return { name: pair.slice(0, at), value: pair.slice(at + 1), settings };
  });
}

export function errorOf(res: Response): unknown {
  const { requestId, ...error } = (res.body as { error: Record<string, unknown> }).error;
  expect(requestId).toBe(res.headers['x-request-id']);
  return { status: res.status, ...error };
}

/** All that a browser can see of an answer. */
export function visible(res: Response): unknown {
  // The ETag is a hash of the body, so the random request id changes it too.
  const {
    'x-request-id': requestId,
    date,
    etag,
    ...headers
  } = res.headers as Record<string, string>;
  expect([date, etag]).not.toContain(undefined);
  return { status: res.status, headers, body: res.text.replace(requestId ?? '', '<id>') };
}
