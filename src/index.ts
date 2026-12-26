import { ApolloServer } from '@apollo/server';
import { handlers, startServerAndCreateLambdaHandler } from '@as-integrations/aws-lambda';
import { GraphQLError } from 'graphql';

const typeDefs = `#graphql
  type Query {
    health: String!
    hello(name: String!): String!
  }
`;

const resolvers = {
  Query: {
    health: () => 'ok',
    hello: (_parent: unknown, { name }: { name: string }) => {
      if (!name.trim()) {
        throw new GraphQLError('name must not be blank', { extensions: { code: 'BAD_USER_INPUT' } });
      }
      return `Hello, ${name}!`;
    },
  },
};

const server = new ApolloServer({
  typeDefs,
  resolvers,
  // Never leak stack traces, even if NODE_ENV=production is missing.
  includeStacktraceInErrorResponses: false,
});

export const handler = startServerAndCreateLambdaHandler(
  server,
  handlers.createAPIGatewayProxyEventV2RequestHandler(),
);
