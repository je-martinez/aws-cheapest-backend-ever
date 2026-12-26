import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as aws from '@pulumi/aws';
import * as pulumi from '@pulumi/pulumi';
import { providerArgs } from './target.ts';

const config = new pulumi.Config();
const stack = pulumi.getStack();
const endpoint = process.env.FLOCI_ENDPOINT;
const provider = new aws.Provider(
  'target',
  providerArgs(stack, config.require('region'), endpoint, process.env.AWS_DEV_ACCOUNT_ID),
);
const opts = { provider };

const zip = fileURLToPath(new URL('../dist/lambda.zip', import.meta.url));
// The same format as Lambda's CodeSha256.
export const artifactSha256 = createHash('sha256').update(readFileSync(zip)).digest('base64');

const name = 'cheapest-backend-graphql';

const logs = new aws.cloudwatch.LogGroup('logs', { name: `/aws/lambda/${name}`, retentionInDays: 7 }, opts);

const role = new aws.iam.Role(
  'role',
  {
    name,
    assumeRolePolicy: JSON.stringify({
      Version: '2012-10-17',
      Statement: [{ Effect: 'Allow', Action: 'sts:AssumeRole', Principal: { Service: 'lambda.amazonaws.com' } }],
    }),
  },
  opts,
);

const writeLogs = new aws.iam.RolePolicy(
  'write-logs',
  {
    name: 'write-logs',
    role: role.name,
    policy: pulumi.jsonStringify({
      Version: '2012-10-17',
      Statement: [
        {
          Effect: 'Allow',
          Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
          Resource: pulumi.interpolate`${logs.arn}:*`,
        },
      ],
    }),
  },
  opts,
);

const fn = new aws.lambda.Function(
  'graphql',
  {
    name,
    role: role.arn,
    runtime: 'nodejs24.x',
    architectures: ['arm64'],
    handler: 'index.handler',
    code: new pulumi.asset.FileArchive(zip),
    sourceCodeHash: artifactSha256,
    memorySize: 256,
    timeout: 10,
    environment: { variables: { NODE_ENV: 'production' } },
  },
  // Lambda creates its own log group, without retention, if it runs before this one exists.
  { ...opts, dependsOn: [logs, writeLogs] },
);

const api = new aws.apigatewayv2.Api('api', { name, protocolType: 'HTTP' }, opts);

const integration = new aws.apigatewayv2.Integration(
  'lambda',
  {
    apiId: api.id,
    integrationType: 'AWS_PROXY',
    integrationUri: fn.arn,
    integrationMethod: 'POST',
    payloadFormatVersion: '2.0',
  },
  opts,
);

new aws.apigatewayv2.Route(
  'post-graphql',
  { apiId: api.id, routeKey: 'POST /graphql', target: pulumi.interpolate`integrations/${integration.id}` },
  opts,
);

new aws.apigatewayv2.Stage('default', { apiId: api.id, name: '$default', autoDeploy: true }, opts);

new aws.lambda.Permission(
  'invoke',
  {
    statementId: 'invoke-from-http-api',
    action: 'lambda:InvokeFunction',
    function: fn.name,
    principal: 'apigateway.amazonaws.com',
    sourceArn: pulumi.interpolate`${api.executionArn}/*/*/graphql`,
  },
  opts,
);

// Floci serves APIs under a path of its own endpoint. This is the only output that differs between targets.
export const graphqlUrl = endpoint
  ? pulumi.interpolate`${endpoint}/execute-api/${api.id}/$default/graphql`
  : pulumi.interpolate`${api.apiEndpoint}/graphql`;
