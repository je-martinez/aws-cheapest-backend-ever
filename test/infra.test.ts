import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as pulumi from '@pulumi/pulumi';
import { providerArgs } from '../infra/target.ts';

const region = 'us-east-1';
const endpoint = 'http://localhost:4566';
const accountId = '111122223333';

test('local-floci sends every service to the emulator with dummy credentials', () => {
  const args = providerArgs('local-floci', region, endpoint);
  assert.deepEqual(args.endpoints, [
    { apigatewayv2: endpoint, iam: endpoint, lambda: endpoint, logs: endpoint, sts: endpoint },
  ]);
  assert.equal(args.accessKey, 'test');
  assert.equal(args.secretKey, 'test');
  assert.equal(args.skipMetadataApiCheck, true);
  assert.equal(args.skipCredentialsValidation, true);
});

for (const bad of [
  undefined,
  '',
  'localhost:4566',
  'https://lambda.us-east-1.amazonaws.com',
  'http://localhost.amazonaws.com:4566',
  'http://localhost:4566@lambda.us-east-1.amazonaws.com',
  'http://localhost:4566/path',
  'http://localhost',
  'https://lambda.us-east-1.amazonaws.com/?http://localhost:4566',
]) {
  test(`local-floci rejects the endpoint ${bad}`, () => {
    assert.throws(() => providerArgs('local-floci', region, bad), /endpoint/);
  });
}

test('aws-dev needs an account ID and only allows that account', () => {
  assert.throws(() => providerArgs('aws-dev', region), /AWS_DEV_ACCOUNT_ID/);
  assert.throws(() => providerArgs('aws-dev', region, undefined, 'x'), /AWS_DEV_ACCOUNT_ID/);
  assert.deepEqual(providerArgs('aws-dev', region, undefined, accountId), { region, allowedAccountIds: [accountId] });
});

test('aws-dev rejects an emulator endpoint', () => {
  assert.throws(() => providerArgs('aws-dev', region, endpoint, accountId), /endpoint/);
});

test('any other stack is rejected', () => {
  assert.throws(() => providerArgs('local', region, endpoint, accountId), /stack/);
});

test('the committed stack files are safe', () => {
  const file = (stack: string) => readFileSync(`infra/Pulumi.${stack}.yaml`, 'utf8');
  for (const stack of ['local-floci', 'aws-dev']) {
    assert.match(file(stack), /^  pulumi:disable-default-providers: \["\*"\]$/m);
  }
  // The endpoint comes only from FLOCI_ENDPOINT, which scripts/pulumi.sh sets.
  assert.doesNotMatch(file('local-floci') + file('aws-dev'), /endpoint/);
});

type Resource = { type: string; name: string; inputs: Record<string, unknown>; provider: string | undefined };

// Runs the program against Pulumi's mocks: no CLI, no emulator and no AWS.
async function run(stack: string, config: Record<string, string>) {
  const resources: Resource[] = [];
  pulumi.runtime.setAllConfig({ 'aws-cheapest-backend-ever:region': region, ...config });
  await pulumi.runtime.setMocks(
    {
      newResource: ({ type, name, inputs, provider }) => {
        resources.push({ type, name, inputs, provider });
        return { id: `${name}-id`, state: { ...inputs, arn: `arn:${name}`, executionArn: `arn:${name}`, apiEndpoint: 'https://api' } };
      },
      call: ({ inputs }) => inputs,
    },
    'aws-cheapest-backend-ever',
    stack,
  );
  const program = (await import(`../infra/index.ts?${stack}`)) as Record<string, pulumi.Output<string> | string>;
  const outputs = await new Promise<Record<string, string>>((resolve) => {
    pulumi.all({ ...program }).apply((o) => resolve(o as Record<string, string>));
  });
  await pulumi.runtime.disconnect();
  for (const { inputs } of resources) {
    if (inputs.code) inputs.code = await (inputs.code as pulumi.asset.FileArchive).path;
  }
  return { resources: resources.filter((r) => r.type !== 'pulumi:providers:aws'), outputs };
}

test('the program refuses aws-dev without AWS_DEV_ACCOUNT_ID', async () => {
  delete process.env.AWS_DEV_ACCOUNT_ID;
  pulumi.runtime.setAllConfig({ 'aws-cheapest-backend-ever:region': region });
  await pulumi.runtime.setMocks(
    { newResource: ({ name, inputs }) => ({ id: name, state: inputs }), call: ({ inputs }) => inputs },
    'aws-cheapest-backend-ever',
    'aws-dev',
  );
  const program = '../infra/index.ts?no-account';
  await assert.rejects(import(program), /AWS_DEV_ACCOUNT_ID/);
});

test('both stacks define the same resources with the same artifact', async () => {
  process.env.FLOCI_ENDPOINT = endpoint;
  const local = await run('local-floci', {});
  delete process.env.FLOCI_ENDPOINT;
  process.env.AWS_DEV_ACCOUNT_ID = accountId;
  const aws = await run('aws-dev', {});

  const graph = ({ resources }: typeof local) =>
    resources.map(({ type, name, inputs }) => ({ type, name, inputs })).sort((a, b) => a.type.localeCompare(b.type));
  assert.deepEqual(graph(local), graph(aws));
  assert.deepEqual(
    graph(local).map((r) => r.type),
    [
      'aws:apigatewayv2/api:Api',
      'aws:apigatewayv2/integration:Integration',
      'aws:apigatewayv2/route:Route',
      'aws:apigatewayv2/stage:Stage',
      'aws:cloudwatch/logGroup:LogGroup',
      'aws:iam/role:Role',
      'aws:iam/rolePolicy:RolePolicy',
      'aws:lambda/function:Function',
      'aws:lambda/permission:Permission',
    ],
  );
  for (const r of [...local.resources, ...aws.resources]) assert.match(r.provider ?? '', /::target::/, r.type);

  const sha256 = createHash('sha256').update(readFileSync('dist/lambda.zip')).digest('base64');
  assert.equal(local.outputs.artifactSha256, sha256);
  assert.equal(aws.outputs.artifactSha256, sha256);
  assert.equal(aws.outputs.graphqlUrl, 'https://api/graphql');
  assert.match(local.outputs.graphqlUrl ?? '', /^http:\/\/localhost:4566\/.*\/graphql$/);

  const input = (type: string) => local.resources.find((r) => r.type === type)?.inputs;
  assert.equal(input('aws:apigatewayv2/route:Route')?.routeKey, 'POST /graphql');
  assert.equal(input('aws:apigatewayv2/integration:Integration')?.payloadFormatVersion, '2.0');
  assert.deepEqual(input('aws:lambda/function:Function')?.environment, { variables: { NODE_ENV: 'production' } });
  // The execution role may only write to the function's own log group.
  assert.deepEqual(JSON.parse(String(input('aws:iam/rolePolicy:RolePolicy')?.policy)).Statement, [
    { Effect: 'Allow', Action: ['logs:CreateLogStream', 'logs:PutLogEvents'], Resource: 'arn:logs:*' },
  ]);
});
