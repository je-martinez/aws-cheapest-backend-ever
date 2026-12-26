import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2, Context } from 'aws-lambda';

// The tests run the built bundle, because that is what is deployed. `pnpm test` builds it first.
const bundle = new URL('../dist/index.mjs', import.meta.url).href;
const { handler } = (await import(bundle)) as {
  handler: (event: APIGatewayProxyEventV2, context: Context) => Promise<APIGatewayProxyStructuredResultV2>;
};

// API Gateway HTTP API event, payload format 2.0:
// https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-lambda.html
function event(body: string | undefined, isBase64Encoded = false): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: 'POST /graphql',
    rawPath: '/graphql',
    rawQueryString: '',
    headers: { 'content-type': 'application/json' },
    requestContext: {
      accountId: '000000000000',
      apiId: 'api',
      domainName: 'localhost',
      domainPrefix: 'api',
      http: { method: 'POST', path: '/graphql', protocol: 'HTTP/1.1', sourceIp: '127.0.0.1', userAgent: 'test' },
      requestId: 'request',
      routeKey: 'POST /graphql',
      stage: '$default',
      time: '01/Jan/2026:00:00:00 +0000',
      timeEpoch: 1767225600000,
    },
    isBase64Encoded,
    ...(body !== undefined && { body }),
  };
}

const invoke = (e: APIGatewayProxyEventV2) => handler(e, {} as Context);

async function graphql(query: string, variables?: Record<string, unknown>) {
  const response = await invoke(event(JSON.stringify({ query, variables })));
  return { response, result: JSON.parse(response.body ?? 'null') };
}

test('answers the health query with a payload 2.0 response', async () => {
  const { response, result } = await graphql('{ health }');
  assert.equal(response.statusCode, 200);
  assert.match(String(response.headers?.['content-type']), /^application\/json/);
  assert.deepEqual(result, { data: { health: 'ok' } });
});

test('passes variables to the hello query', async () => {
  const { response, result } = await graphql('query ($name: String!) { hello(name: $name) }', { name: 'Ada' });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(result, { data: { hello: 'Hello, Ada!' } });
});

test('decodes a base64 body', async () => {
  const body = Buffer.from(JSON.stringify({ query: '{ health }' })).toString('base64');
  const response = await invoke(event(body, true));
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.body ?? ''), { data: { health: 'ok' } });
});

test('rejects malformed JSON', async () => {
  const response = await invoke(event('{"query":'));
  assert.equal(response.statusCode, 400);
});

test('rejects a request without a body', async () => {
  const response = await invoke(event(undefined));
  assert.equal(response.statusCode, 400);
});

test('rejects an unknown field without a stack trace', async () => {
  const { response, result } = await graphql('{ missing }');
  assert.equal(response.statusCode, 400);
  assert.deepEqual(result.errors[0].extensions, { code: 'GRAPHQL_VALIDATION_FAILED' });
});

test('rejects a missing variable', async () => {
  const { response, result } = await graphql('query ($name: String!) { hello(name: $name) }');
  assert.equal(response.statusCode, 400);
  assert.equal(result.errors[0].extensions.code, 'BAD_USER_INPUT');
});

test('reports a resolver error without a stack trace', async () => {
  const { response, result } = await graphql('{ hello(name: " ") }');
  assert.equal(response.statusCode, 200);
  assert.equal(result.data, null);
  assert.equal(result.errors[0].message, 'name must not be blank');
  assert.deepEqual(result.errors[0].path, ['hello']);
  assert.deepEqual(result.errors[0].extensions, { code: 'BAD_USER_INPUT' });
});
