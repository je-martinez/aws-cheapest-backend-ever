import * as aws from '@pulumi/aws';
import * as pulumi from '@pulumi/pulumi';

/** The public HTTP API. Its only route is POST /graphql, which invokes the function. */
export function httpApi(name: string, fn: aws.lambda.Function, opts: pulumi.CustomResourceOptions): aws.apigatewayv2.Api {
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

  new aws.apigatewayv2.Stage(
    'default',
    {
      apiId: api.id,
      name: '$default',
      autoDeploy: true,
      // The API is public, so this is what limits the bill. Best effort: see docs/aws-deployment.md.
      defaultRouteSettings: { throttlingRateLimit: 10, throttlingBurstLimit: 20 },
    },
    opts,
  );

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

  return api;
}
