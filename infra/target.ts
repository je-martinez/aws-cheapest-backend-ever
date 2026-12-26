import type { ProviderArgs } from '@pulumi/aws';

// The stack name alone decides the target, and anything unexpected throws: a local run must never reach AWS.
export function providerArgs(stack: string, region: string, endpoint?: string, accountId?: string): ProviderArgs {
  if (stack === 'local-floci') {
    if (!endpoint || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(endpoint)) {
      throw new Error(`local-floci needs an emulator endpoint like http://localhost:4566, not "${endpoint ?? ''}"`);
    }
    return {
      region,
      accessKey: 'test',
      secretKey: 'test',
      skipMetadataApiCheck: true,
      // This validation ignores the STS endpoint below and calls the real AWS (seen with @pulumi/aws 7.58.0).
      skipCredentialsValidation: true,
      // Every AWS service that the program uses must be here. For any other, scripts/pulumi.sh sets a dead endpoint.
      endpoints: [{ apigatewayv2: endpoint, iam: endpoint, lambda: endpoint, logs: endpoint, sts: endpoint }],
    };
  }
  if (stack === 'aws-dev') {
    if (endpoint) throw new Error('aws-dev must not have an emulator endpoint');
    if (!/^\d{12}$/.test(accountId ?? '')) {
      throw new Error('aws-dev creates real AWS resources. With approval, set AWS_DEV_ACCOUNT_ID to the target account');
    }
    return { region, allowedAccountIds: [accountId!] };
  }
  throw new Error(`Unknown stack "${stack}": use local-floci or aws-dev`);
}
