import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as aws from '@pulumi/aws';
import * as pulumi from '@pulumi/pulumi';

const zip = fileURLToPath(new URL('../dist/lambda.zip', import.meta.url));
// The same format as Lambda's CodeSha256.
export const artifactSha256 = createHash('sha256').update(readFileSync(zip)).digest('base64');

/** The GraphQL Lambda function, with its log group and a role that can only write to it. */
export function graphqlFunction(name: string, opts: pulumi.CustomResourceOptions): aws.lambda.Function {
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

  return new aws.lambda.Function(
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
}
