import test from 'node:test';
import assert from 'node:assert/strict';
import type { VercelRequest, VercelResponse } from '@vercel/node';

process.env.DATABASE_URL ??= 'postgresql://test:test@localhost:5432/test';
const { default: handler } = await import('../api/router.ts');

interface CapturedResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: unknown;
  ended: boolean;
  chunks: string[];
}

function makeMockPair(opts: {
  method?: string;
  url?: string;
  query?: Record<string, string | string[]>;
  body?: unknown;
  headers?: Record<string, string>;
}): { req: VercelRequest; res: VercelResponse; captured: CapturedResponse } {
  const captured: CapturedResponse = {
    statusCode: 200,
    headers: {},
    body: undefined,
    ended: false,
    chunks: [],
  };

  const req = {
    method: opts.method ?? 'GET',
    url: opts.url ?? '/api/router',
    query: opts.query ?? {},
    body: opts.body,
    headers: opts.headers ?? {},
  } as unknown as VercelRequest;

  const res = {
    status(code: number) {
      captured.statusCode = code;
      return this;
    },
    setHeader(name: string, value: string | number | readonly string[]) {
      captured.headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
      return this;
    },
    json(payload: unknown) {
      captured.body = payload;
      captured.ended = true;
      return this;
    },
    send(payload: unknown) {
      captured.body = payload;
      captured.ended = true;
      return this;
    },
    write(chunk: string) {
      captured.chunks.push(String(chunk));
      return true;
    },
    end(payload?: unknown) {
      if (payload !== undefined) captured.body = payload;
      captured.ended = true;
      return this;
    },
  } as unknown as VercelResponse;

  return { req, res, captured };
}

test('router integration: dispatches /api/agent/profile via __route query', async () => {
  const { req, res, captured } = makeMockPair({
    method: 'GET',
    url: '/api/router?__route=agent/profile',
    query: { __route: 'agent/profile' },
  });

  await handler(req, res);

  assert.equal(captured.statusCode, 200);
  const body = captured.body as { schema_version: string; person: { name: string } };
  assert.equal(body.schema_version, '3.0');
  assert.equal(body.person.name, 'Alexander Campos');
});

test('router integration: dispatches /api/agent/context via req.url fallback without __route', async () => {
  const { req, res, captured } = makeMockPair({
    method: 'GET',
    url: '/api/agent/context/',
    query: {},
  });

  await handler(req, res);

  assert.equal(captured.statusCode, 200);
  assert.ok(captured.body && typeof captured.body === 'object');
});

test('router integration: dispatches POST /api/agent/a2a validation and get-profile skill', async () => {
  const bad = makeMockPair({
    method: 'POST',
    url: '/api/agent/a2a',
    query: { __route: 'agent/a2a' },
    body: { id: 'req-1' },
  });
  await handler(bad.req, bad.res);
  assert.equal(bad.captured.statusCode, 400);
  assert.match((bad.captured.body as { error: string }).error, /Invalid A2A task/);

  const good = makeMockPair({
    method: 'POST',
    url: '/api/agent/a2a',
    query: { __route: 'agent/a2a' },
    body: {
      id: 'req-2',
      skill: 'get-profile',
      message: { role: 'user', parts: [{ type: 'text', text: 'profile' }] },
    },
  });
  await handler(good.req, good.res);
  assert.equal(good.captured.statusCode, 200);
});

test('router integration: returns 404 for unknown route and rejects nested audit paths', async () => {
  const unknown = makeMockPair({
    method: 'GET',
    url: '/api/unknown-route-xyz',
    query: { __route: 'unknown-route-xyz' },
  });
  await handler(unknown.req, unknown.res);
  assert.equal(unknown.captured.statusCode, 404);
  assert.deepEqual(unknown.captured.body, { error: 'Not found' });

  const nestedAudit = makeMockPair({
    method: 'GET',
    url: '/api/audit/invalid/nested/path',
    query: { __route: 'audit/invalid/nested/path' },
  });
  await handler(nestedAudit.req, nestedAudit.res);
  assert.equal(nestedAudit.captured.statusCode, 404);
  assert.deepEqual(nestedAudit.captured.body, { error: 'Not found' });
});
