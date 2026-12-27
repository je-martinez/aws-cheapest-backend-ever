import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

// Real HTTP requests to API Gateway: the emulated one or, by hand, the one in AWS (docs/aws-deployment.md).
// test/handler.test.ts calls the handler directly instead.
// Not named *.test.ts, because `pnpm test` must run without Docker. scripts/e2e.sh deploys, runs this and cleans up.
const url = process.env.GRAPHQL_URL ?? '';
const floci = /^http:\/\/127\.0\.0\.1:\d+\/execute-api\/[^/]+\/\$default\/graphql$/;
const aws = /^https:\/\/[a-z0-9]+\.execute-api\.us-east-1\.amazonaws\.com\/graphql$/;
assert.ok(floci.test(url) || aws.test(url), `GRAPHQL_URL is "${url}". Run pnpm test:e2e, or see docs/aws-deployment.md`);

const send = (body: string, target = url) =>
  fetch(target, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
    signal: AbortSignal.timeout(30_000),
  });

async function graphql(query: string, variables?: Record<string, unknown>) {
  const response = await send(JSON.stringify({ query, variables }));
  return { response, result: (await response.json()) as any };
}

// The first request makes Floci pull the Lambda image. Only this step retries, so the tests hide no failure.
before(async () => {
  const deadline = Date.now() + 120_000;
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      const response = await send('{"query":"{ health }"}');
      if (response.ok) return;
      last = `HTTP ${response.status}: ${await response.text()}`;
    } catch (error) {
      last = error;
    }
    await sleep(1_000);
  }
  throw new Error('The API was not ready in 120 seconds', { cause: last });
});

test('HTTP: answers the health query', async () => {
  const { response, result } = await graphql('{ health }');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
  assert.deepEqual(result, { data: { health: 'ok' } });
});

test('HTTP: passes variables to the hello query', async () => {
  const { response, result } = await graphql('query ($name: String!) { hello(name: $name) }', { name: 'Zoë' });
  assert.equal(response.status, 200);
  assert.deepEqual(result, { data: { hello: 'Hello, Zoë!' } });
});

test('HTTP: rejects a missing variable', async () => {
  const { response, result } = await graphql('query ($name: String!) { hello(name: $name) }');
  assert.equal(response.status, 400);
  assert.equal(result.errors[0].extensions.code, 'BAD_USER_INPUT');
});

test('HTTP: rejects an unknown field without a stack trace', async () => {
  const { response, result } = await graphql('{ missing }');
  assert.equal(response.status, 400);
  assert.deepEqual(result.errors[0].extensions, { code: 'GRAPHQL_VALIDATION_FAILED' });
});

test('HTTP: rejects malformed JSON', async () => {
  const response = await send('{"query":');
  assert.equal(response.status, 400);
});

test('HTTP: reports a resolver error without a stack trace', async () => {
  const { response, result } = await graphql('{ hello(name: " ") }');
  assert.equal(response.status, 200);
  assert.equal(result.data, null);
  assert.equal(result.errors[0].message, 'name must not be blank');
  assert.deepEqual(result.errors[0].extensions, { code: 'BAD_USER_INPUT' });
});

// The Lambda never sees these requests: API Gateway itself answers them.
test('HTTP: API Gateway only routes POST /graphql', async () => {
  const get = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  const otherPath = await send('{"query":"{ health }"}', url.replace(/graphql$/, 'other'));
  for (const response of [get, otherPath]) {
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { message: 'Not Found' });
  }
});
