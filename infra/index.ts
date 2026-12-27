import * as aws from '@pulumi/aws';
import * as pulumi from '@pulumi/pulumi';
import { graphqlFunction } from './graphql-function.ts';
import { httpApi } from './http-api.ts';
import { providerArgs } from './target.ts';

const config = new pulumi.Config();
const stack = pulumi.getStack();
const endpoint = process.env.FLOCI_ENDPOINT;
const provider = new aws.Provider(
  'target',
  providerArgs(stack, config.require('region'), endpoint, process.env.AWS_DEV_ACCOUNT_ID),
);
const opts = { provider };

const name = 'cheapest-backend-graphql';
const fn = graphqlFunction(name, opts);
const api = httpApi(name, fn, opts);

export { artifactSha256 } from './graphql-function.ts';

// Floci serves APIs under a path of its own endpoint. This is the only output that differs between targets.
export const graphqlUrl = endpoint
  ? pulumi.interpolate`${endpoint}/execute-api/${api.id}/$default/graphql`
  : pulumi.interpolate`${api.apiEndpoint}/graphql`;
