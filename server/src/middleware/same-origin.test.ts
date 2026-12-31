import { Router } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.ts';
import { createMemoryLogger } from '../test-utils.ts';

const HOST = 'loopline.test:5173';

function setup() {
  const extraRouter = Router();
  extraRouter.all('/test/data', (_req, res) => {
    res.json({ ok: true });
  });
  return createApp({
    logger: createMemoryLogger().logger,
    checkDatabase: () => Promise.resolve(),
    authRouter: Router(),
    profileRouter: Router(),
    companiesRouter: Router(),
    receivedInvitationsRouter: Router(),
    companyArea: Router(),
    extraRouter,
  });
}

type Method = 'get' | 'head' | 'options' | 'post' | 'put' | 'patch' | 'delete';

async function statusOf(headers: Record<string, string>, method: Method = 'post') {
  const res = await request(setup())
    [method]('/test/data')
    .set({ Host: HOST, ...headers });
  return res.status;
}

describe('requests that change data', () => {
  it.each([
    ['same-origin', 200],
    ['same-site', 403],
    ['cross-site', 403],
    ['none', 403],
    ['', 403],
  ])('Sec-Fetch-Site %j: %i', async (site, status) => {
    expect(await statusOf({ 'Sec-Fetch-Site': site })).toBe(status);
  });

  it('believes Sec-Fetch-Site and not Origin when both are there', async () => {
    const ours = `http://${HOST}`;
    expect(await statusOf({ 'Sec-Fetch-Site': 'cross-site', Origin: ours })).toBe(403);
    expect(await statusOf({ 'Sec-Fetch-Site': 'same-origin', Origin: 'http://x.test' })).toBe(200);
  });

  it.each([
    [`http://${HOST}`, 200],
    ['http://loopline.test', 403], // another port is another origin
    ['http://evil.test:5173', 403],
    ['http://loopline.test:5173.evil.test', 403],
    ['null', 403], // what a browser sends from a sandboxed frame
    ['not a url', 403],
  ])('without Sec-Fetch-Site, Origin %j: %i', async (origin, status) => {
    expect(await statusOf({ Origin: origin })).toBe(status);
  });

  it('allows a request with neither header, such as one from curl', async () => {
    expect(await statusOf({})).toBe(200);
  });

  it.each(['post', 'put', 'patch', 'delete'] as const)('checks %s', async (method) => {
    expect(await statusOf({ 'Sec-Fetch-Site': 'cross-site' }, method)).toBe(403);
  });
});

it.each(['get', 'head', 'options'] as const)(
  'lets %s from another site through',
  async (method) => {
    expect(await statusOf({ 'Sec-Fetch-Site': 'cross-site' }, method)).toBe(200);
  },
);
