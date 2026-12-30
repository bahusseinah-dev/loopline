import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiError, apiRequest } from './api.ts';

const schema = z.object({ seconds: z.number() });
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

async function errorOf(call: Promise<unknown>): Promise<ApiError> {
  const error: unknown = await call.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof ApiError)) throw new Error('expected an ApiError');
  return error;
}

describe('apiRequest', () => {
  it('sends JSON and returns the checked answer', async () => {
    fetchMock.mockResolvedValue(Response.json({ seconds: 60, extra: true }));
    const answer = await apiRequest(schema, '/api/auth/x', {
      method: 'POST',
      body: { a: 1 },
      userId: null,
    });

    expect(answer).toEqual({ seconds: 60 });
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/x', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"a":1}',
    });
  });

  it('says whom the page was opened for when it changes data', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(Response.json({ seconds: 60 })));
    await apiRequest(schema, '/api/auth/x', { method: 'PUT', body: {}, userId: 'sara' });
    await apiRequest(schema, '/api/auth/x', { method: 'POST', userId: null });
    await apiRequest(schema, '/api/auth/x');
    const sent = fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers));
    expect(sent.map((headers) => headers.get('X-User-Id'))).toEqual(['sara', null, null]);
  });

  it('names the company of the page, and the error knows it too', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(Response.json({ seconds: 60 })));
    await apiRequest(schema, '/api/tasks', { companyId: 'nasaq' });
    await apiRequest(schema, '/api/tasks', { method: 'PUT', userId: 'sara', companyId: 'other' });
    await apiRequest(schema, '/api/profile');
    const sent = fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers));
    expect(sent.map((headers) => headers.get('X-Company-Id'))).toEqual(['nasaq', 'other', null]);

    const error = { code: 'NOT_A_MEMBER', requestId: 'r' };
    fetchMock.mockResolvedValue(Response.json({ error }, { status: 403 }));
    expect(await errorOf(apiRequest(schema, '/api/tasks', { companyId: 'nasaq' }))).toMatchObject({
      code: 'NOT_A_MEMBER',
      companyId: 'nasaq',
    });
  });

  it('a request about a company cannot forget it', () => {
    // Never called: the type check fails if one of these stops being an error.
    const mistakes = [
      // @ts-expect-error no options
      () => apiRequest(schema, '/api/tasks'),
      // @ts-expect-error no company when changing data
      () => apiRequest(schema, '/api/tasks', { method: 'POST', userId: 'sara' }),
      // @ts-expect-error /api/company is about one, /api/companies is not
      () => apiRequest(schema, '/api/company', {}),
    ];
    expect(mistakes).toHaveLength(3);
  });

  it('throws the code and the details of our errors', async () => {
    const error = { code: 'TOO_MANY_ATTEMPTS', requestId: 'r', retryAfterSeconds: 90 };
    fetchMock.mockResolvedValue(Response.json({ error }, { status: 429 }));
    expect(await errorOf(apiRequest(schema, '/api/auth/x'))).toMatchObject({
      code: 'TOO_MANY_ATTEMPTS',
      retryAfterSeconds: 90,
      fields: [],
    });
  });

  it.each([
    ['no connection', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['an empty 500', () => Promise.resolve(new Response('', { status: 500 }))],
    ['a 502 page', () => Promise.resolve(new Response('<html>', { status: 502 }))],
    ['a 200 that is not ours', () => Promise.resolve(Response.json({ other: 1 }))],
    [
      'an unknown code',
      () =>
        Promise.resolve(Response.json({ error: { code: 'NEW', requestId: 'r' } }, { status: 400 })),
    ],
  ])('INTERNAL: %s', async (_name, answer) => {
    fetchMock.mockImplementation(answer);
    expect((await errorOf(apiRequest(schema, '/api/auth/x'))).code).toBe('INTERNAL');
  });

  it('does not turn a stopped request into an error of ours', async () => {
    const reason = new DOMException('stopped', 'AbortError');
    fetchMock.mockRejectedValue(reason);
    const call = apiRequest(schema, '/api/auth/x', { signal: AbortSignal.abort() });
    await expect(call).rejects.toBe(reason);
  });
});
